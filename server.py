from __future__ import annotations

import os
import re
from pathlib import Path
from typing import Any

import app_store
from agents.ayit_env import configure_google_env
from fastapi import Body, FastAPI, File, HTTPException, UploadFile
from fastapi.responses import FileResponse, PlainTextResponse, Response
from fastapi.staticfiles import StaticFiles
from google.adk.cli.fast_api import get_fast_api_app

from agents.document_rag import (
    assign_unscoped_documents,
    delete_document,
    delete_project_documents,
    ingest_document,
    list_documents,
    read_markdown,
    retry_document,
    search_uploaded_docs,
    set_active_project,
)


ROOT = Path(__file__).resolve().parent
DIST_DIR = ROOT / "dist"
AGENTS_DIR = ROOT / "agents"


configure_google_env(ROOT)

app = FastAPI(title="AYIT ADK Workflow")
app_store.ensure_seeded()


def _extract_instruction(agent_file: Path) -> str:
    source = agent_file.read_text(encoding="utf-8")
    match = re.search(r"instruction\s*=\s*([\"']{3})([\s\S]*?)\1", source)
    if not match:
        return ""
    return match.group(2).strip()


def _load_agent_instructions() -> dict[str, str]:
    return {agent["id"]: agent.get("instruction", "") for agent in _load_builtin_agents()}


def _agent_description(agent_file: Path) -> str:
    source = agent_file.read_text(encoding="utf-8")
    match = re.search(r"description\s*=\s*([\"'])(.*?)\1", source, re.DOTALL)
    return match.group(2).strip() if match else ""


def _is_hidden_from_workflow(agent_file: Path) -> bool:
    source = agent_file.read_text(encoding="utf-8")
    return bool(re.search(r"hidden_from_workflow\s*=\s*True", source))


def _load_builtin_agent_sources() -> list[dict[str, Any]]:
    agents: list[dict[str, Any]] = []
    for agent_file in AGENTS_DIR.glob("*/agent.py"):
        app_name = agent_file.parent.name
        agents.append(
            {
                "id": app_name,
                "kind": "builtin",
                "name": app_name,
                "description": _agent_description(agent_file),
                "instruction": _extract_instruction(agent_file),
                "usesSearch": "use_search=True" in agent_file.read_text(encoding="utf-8"),
                "usesDocumentSearch": True,
                "artifactTypes": [],
                "archivedAt": "",
                "createdAt": "",
                "updatedAt": "",
                "hiddenFromWorkflow": _is_hidden_from_workflow(agent_file),
            }
        )
    return sorted(agents, key=lambda item: item["name"])


def _load_builtin_agents() -> list[dict[str, Any]]:
    return app_store.apply_builtin_agent_overrides(_load_builtin_agent_sources())


def _get_builtin_agent_source(agent_id: str) -> dict[str, Any]:
    for agent in _load_builtin_agent_sources():
        if agent["id"] == agent_id:
            return agent
    raise FileNotFoundError(f"{agent_id} not found.")


def _get_builtin_agent(agent_id: str) -> dict[str, Any]:
    for agent in _load_builtin_agents():
        if agent["id"] == agent_id:
            return agent
    raise FileNotFoundError(f"{agent_id} not found.")


adk_app = get_fast_api_app(
    agents_dir=str(AGENTS_DIR),
    web=False,
    host="0.0.0.0",
    port=int(os.environ.get("PORT", "8080")),
    use_local_storage=False,
    session_service_uri=os.environ.get("ADK_SESSION_SERVICE_URI", "memory://"),
    artifact_service_uri=os.environ.get("ADK_ARTIFACT_SERVICE_URI", "memory://"),
    memory_service_uri=os.environ.get("ADK_MEMORY_SERVICE_URI", "memory://"),
    allow_origins=["*"],
    default_llm_model=os.environ.get("AYIT_MODEL", "gemini-flash-latest"),
)

app.mount("/adk", adk_app)


@app.get("/healthz")
def healthz():
    return {"ok": True}


@app.get("/api/agent-instructions")
def agent_instructions():
    return _load_agent_instructions()


@app.get("/api/bootstrap")
def bootstrap():
    return {
        "settings": app_store.get_settings(),
        "projects": app_store.list_projects(include_archived=True),
        "workflowTemplates": app_store.list_templates(include_archived=True),
        "customAgents": app_store.list_custom_agents(include_archived=True),
        "builtinAgents": _load_builtin_agents(),
    }


@app.get("/api/projects")
def projects():
    return {"projects": app_store.list_projects(include_archived=True), "settings": app_store.get_settings()}


@app.post("/api/projects")
def create_project(payload: dict[str, Any] = Body(default_factory=dict)):
    try:
        project = app_store.create_project(name=payload.get("name"), template_id=payload.get("templateId"))
        return {"project": project, "settings": app_store.get_settings()}
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/projects/import")
def import_project(payload: dict[str, Any] = Body(default_factory=dict)):
    legacy_state = payload.get("legacyState")
    try:
        if isinstance(legacy_state, dict):
            name = legacy_state.get("project", {}).get("name") or "Imported AYIT project"
            project = app_store.create_project(name=name, workspace=legacy_state)
            assign_unscoped_documents(project["id"])
        else:
            project = app_store.import_project_record(payload)
        return {"project": project, "settings": app_store.get_settings()}
    except (FileNotFoundError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/projects/{project_id}")
def get_project(project_id: str):
    try:
        app_store.save_settings({"lastOpenedProjectId": project_id})
        return {"project": app_store.get_project(project_id), "settings": app_store.get_settings()}
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.put("/api/projects/{project_id}")
def update_project(project_id: str, payload: dict[str, Any] = Body(default_factory=dict)):
    try:
        payload["id"] = project_id
        return {"project": app_store.save_project(payload), "settings": app_store.get_settings()}
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/projects/{project_id}/duplicate")
def duplicate_project(project_id: str, payload: dict[str, Any] = Body(default_factory=dict)):
    try:
        return {"project": app_store.duplicate_project(project_id, payload.get("name")), "settings": app_store.get_settings()}
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/projects/{project_id}/archive")
def archive_project(project_id: str, payload: dict[str, Any] = Body(default_factory=dict)):
    try:
        return {"project": app_store.archive_project(project_id, bool(payload.get("archived", True)))}
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.delete("/api/projects/{project_id}")
def remove_project(project_id: str):
    try:
        app_store.get_project(project_id)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    delete_project_documents(project_id)
    app_store.delete_project(project_id)
    return Response(status_code=204)


@app.get("/api/projects/{project_id}/export")
def export_project(project_id: str):
    try:
        return app_store.export_project_record(project_id, list_documents(project_id))
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/projects/{project_id}/documents/activate-search")
def activate_project_document_search(project_id: str):
    try:
        app_store.get_project(project_id)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return set_active_project(project_id)


@app.get("/api/projects/{project_id}/documents")
def project_documents(project_id: str):
    return {"documents": list_documents(project_id)}


@app.post("/api/projects/{project_id}/documents")
async def upload_project_document(project_id: str, file: UploadFile = File(...)):
    filename = file.filename or "uploaded-document"
    try:
        app_store.get_project(project_id)
        content = await file.read()
        return {"document": ingest_document(project_id, filename, content)}
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/projects/{project_id}/documents/{doc_id}/markdown")
def project_document_markdown(project_id: str, doc_id: str):
    try:
        return PlainTextResponse(read_markdown(doc_id, project_id), media_type="text/markdown; charset=utf-8")
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/projects/{project_id}/documents/{doc_id}/retry")
def retry_project_document(project_id: str, doc_id: str):
    try:
        return {"document": retry_document(doc_id, project_id)}
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.delete("/api/projects/{project_id}/documents/{doc_id}")
def remove_project_document(project_id: str, doc_id: str):
    if not delete_document(doc_id, project_id):
        raise HTTPException(status_code=404, detail="Uploaded document not found.")
    return Response(status_code=204)


@app.get("/api/workflow-templates")
def workflow_templates():
    return {"workflowTemplates": app_store.list_templates(include_archived=True), "settings": app_store.get_settings()}


@app.post("/api/workflow-templates")
def create_or_update_template(payload: dict[str, Any] = Body(default_factory=dict)):
    try:
        return {"workflowTemplate": app_store.save_template(payload), "settings": app_store.get_settings()}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/workflow-templates/import")
def import_template(payload: dict[str, Any] = Body(default_factory=dict)):
    payload = dict(payload)
    payload["id"] = app_store.new_id("template")
    payload["isDefault"] = False
    return {"workflowTemplate": app_store.save_template(payload), "settings": app_store.get_settings()}


@app.get("/api/workflow-templates/{template_id}")
def get_template(template_id: str):
    try:
        return {"workflowTemplate": app_store.get_template(template_id), "settings": app_store.get_settings()}
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.put("/api/workflow-templates/{template_id}")
def update_template(template_id: str, payload: dict[str, Any] = Body(default_factory=dict)):
    payload["id"] = template_id
    try:
        return {"workflowTemplate": app_store.save_template(payload), "settings": app_store.get_settings()}
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/workflow-templates/{template_id}/duplicate")
def duplicate_template(template_id: str, payload: dict[str, Any] = Body(default_factory=dict)):
    try:
        return {"workflowTemplate": app_store.duplicate_template(template_id, payload.get("name"))}
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/workflow-templates/{template_id}/archive")
def archive_template(template_id: str, payload: dict[str, Any] = Body(default_factory=dict)):
    try:
        return {"workflowTemplate": app_store.archive_template(template_id, bool(payload.get("archived", True)))}
    except (FileNotFoundError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/workflow-templates/{template_id}/default")
def mark_default_template(template_id: str):
    try:
        return {"workflowTemplate": app_store.set_default_template(template_id), "settings": app_store.get_settings()}
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.delete("/api/workflow-templates/{template_id}")
def remove_template(template_id: str):
    try:
        app_store.delete_template(template_id)
    except (FileNotFoundError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return Response(status_code=204)


@app.get("/api/custom-agents")
def custom_agents():
    return {"customAgents": app_store.list_custom_agents(include_archived=True), "builtinAgents": _load_builtin_agents()}


@app.post("/api/builtin-agents/{agent_id}/override")
@app.put("/api/builtin-agents/{agent_id}/override")
def update_builtin_agent_override(agent_id: str, payload: dict[str, Any] = Body(default_factory=dict)):
    try:
        base_agent = _get_builtin_agent_source(agent_id)
        app_store.save_builtin_agent_override(agent_id, payload, base_agent)
        return {"builtinAgent": _get_builtin_agent(agent_id)}
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/builtin-agents/{agent_id}/reset")
@app.delete("/api/builtin-agents/{agent_id}/override")
def reset_builtin_agent_override(agent_id: str):
    try:
        _get_builtin_agent_source(agent_id)
        app_store.delete_builtin_agent_override(agent_id)
        return {"builtinAgent": _get_builtin_agent(agent_id)}
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/custom-agents")
def create_or_update_custom_agent(payload: dict[str, Any] = Body(default_factory=dict)):
    return {"customAgent": app_store.save_custom_agent(payload)}


@app.post("/api/custom-agents/import")
def import_custom_agent(payload: dict[str, Any] = Body(default_factory=dict)):
    payload = dict(payload)
    payload["id"] = app_store.new_id("agent")
    return {"customAgent": app_store.save_custom_agent(payload)}


@app.get("/api/custom-agents/{agent_id}")
def get_custom_agent(agent_id: str):
    try:
        return {"customAgent": app_store.get_custom_agent(agent_id)}
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.put("/api/custom-agents/{agent_id}")
def update_custom_agent(agent_id: str, payload: dict[str, Any] = Body(default_factory=dict)):
    payload["id"] = agent_id
    return {"customAgent": app_store.save_custom_agent(payload)}


@app.post("/api/custom-agents/{agent_id}/archive")
def archive_custom_agent(agent_id: str, payload: dict[str, Any] = Body(default_factory=dict)):
    try:
        return {"customAgent": app_store.archive_custom_agent(agent_id, bool(payload.get("archived", True)))}
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.delete("/api/custom-agents/{agent_id}")
def remove_custom_agent(agent_id: str):
    app_store.delete_custom_agent(agent_id)
    return Response(status_code=204)


def _extract_genai_text(response: Any) -> str:
    text = getattr(response, "text", None)
    if isinstance(text, str) and text.strip():
        return text
    candidates = getattr(response, "candidates", None) or []
    for candidate in candidates:
        parts = getattr(getattr(candidate, "content", None), "parts", None) or []
        for part in parts:
            value = getattr(part, "text", None)
            if isinstance(value, str) and value.strip():
                return value
    return ""


def _run_custom_agent(agent: dict[str, Any], project_id: str, prompt: str) -> str:
    from google import genai

    api_key = os.environ.get("GOOGLE_API_KEY") or os.environ.get("GEMINI_API_KEY")
    if not api_key:
        raise RuntimeError("GOOGLE_API_KEY or GEMINI_API_KEY is required to run custom agents.")

    doc_context = ""
    if agent.get("usesDocumentSearch"):
        snippets = search_uploaded_docs(prompt[:1200], top_k=5, project_id=project_id)
        if snippets.get("results"):
            doc_context = "\n\nProject document snippets:\n" + "\n\n".join(
                f"- {item.get('filename', 'unknown')}: {item.get('snippet', '')}" for item in snippets["results"]
            )

    final_prompt = f"""You are the saved custom AYIT agent "{agent.get('name')}".

Agent description:
{agent.get('description') or 'No description.'}

Agent instruction:
{agent.get('instruction') or 'Follow the workflow prompt carefully.'}

{doc_context}

Workflow prompt:
{prompt}"""
    client = genai.Client(api_key=api_key)
    response = client.models.generate_content(
        model=os.environ.get("AYIT_MODEL", "gemini-flash-latest"),
        contents=final_prompt,
    )
    return _extract_genai_text(response)


@app.post("/api/custom-agents/{agent_id}/run")
def run_custom_agent(agent_id: str, payload: dict[str, Any] = Body(default_factory=dict)):
    try:
        agent = app_store.get_custom_agent(agent_id)
        project_id = str(payload.get("projectId") or "")
        prompt = str(payload.get("prompt") or "")
        if not prompt.strip():
            raise ValueError("Prompt is required.")
        raw_text = _run_custom_agent(agent, project_id, prompt)
        return {
            "events": [{"content": {"parts": [{"text": raw_text}]}}],
            "rawText": raw_text,
        }
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.get("/api/documents")
def documents():
    return {"documents": list_documents()}


@app.post("/api/documents")
async def upload_document(file: UploadFile = File(...)):
    raise HTTPException(status_code=400, detail="Use /api/projects/{project_id}/documents for uploads.")


@app.get("/api/documents/{doc_id}/markdown")
def document_markdown(doc_id: str):
    try:
        return PlainTextResponse(read_markdown(doc_id), media_type="text/markdown; charset=utf-8")
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/documents/{doc_id}/retry")
def retry_uploaded_document(doc_id: str):
    try:
        return {"document": retry_document(doc_id)}
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.delete("/api/documents/{doc_id}")
def remove_document(doc_id: str):
    if not delete_document(doc_id):
        raise HTTPException(status_code=404, detail="Uploaded document not found.")
    return Response(status_code=204)


@app.get("/{path:path}", include_in_schema=False)
def serve_frontend(path: str):
    candidate = DIST_DIR / path
    if path and candidate.exists() and candidate.is_file():
        return FileResponse(candidate)
    return FileResponse(DIST_DIR / "index.html")


if DIST_DIR.exists():
    app.mount("/assets", StaticFiles(directory=DIST_DIR / "assets"), name="assets")
