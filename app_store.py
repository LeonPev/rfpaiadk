from __future__ import annotations

import json
import re
import uuid
from copy import deepcopy
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parent
DATA_DIR = ROOT / "data"
PROJECTS_DIR = DATA_DIR / "projects"
TEMPLATES_DIR = DATA_DIR / "workflow_templates"
CUSTOM_AGENTS_DIR = DATA_DIR / "custom_agents"
BUILTIN_AGENT_OVERRIDES_DIR = DATA_DIR / "builtin_agent_overrides"
SETTINGS_PATH = DATA_DIR / "app_settings.json"


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def new_id(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:16]}"


def _ensure_dirs() -> None:
    for directory in (DATA_DIR, PROJECTS_DIR, TEMPLATES_DIR, CUSTOM_AGENTS_DIR, BUILTIN_AGENT_OVERRIDES_DIR):
        directory.mkdir(parents=True, exist_ok=True)


def _json_path(directory: Path, record_id: str) -> Path:
    safe_id = re.sub(r"[^A-Za-z0-9_.-]+", "-", record_id).strip("-")
    if not safe_id:
        raise FileNotFoundError("Record id is empty.")
    return directory / f"{safe_id}.json"


def _read_json(path: Path) -> dict[str, Any]:
    if not path.exists():
        raise FileNotFoundError(f"{path.name} not found.")
    return json.loads(path.read_text(encoding="utf-8"))


def _write_json(path: Path, data: dict[str, Any]) -> dict[str, Any]:
    _ensure_dirs()
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2, sort_keys=True), encoding="utf-8")
    return data


def _list_json(directory: Path) -> list[dict[str, Any]]:
    _ensure_dirs()
    records: list[dict[str, Any]] = []
    for path in sorted(directory.glob("*.json")):
        try:
            records.append(_read_json(path))
        except Exception:
            continue
    return records


DEFAULT_PROJECT = {
    "name": "החלטת רכש AYIT",
    "projectSimpleDescription": "",
    "whyNow": "",
    "whyNowReason": "",
    "workedSoFar": "",
    "workedSoFarDetails": "",
    "notWorkedSoFar": "",
    "notWorkedSoFarDetails": "",
    "desiredOutcome": "",
    "desiredOutcomeDetails": "",
    "inScope": "",
    "inScopeDetails": "",
    "outOfScope": "",
    "outOfScopeDetails": "",
    "successMeasures": "",
    "successSignals": "",
}


DEFAULT_STAGES = [
    {
        "id": "discovery",
        "step": "1",
        "title": "Discovery",
        "description": "Human answers are converted into a shared problem frame.",
        "agentApps": ["discovery_agent"],
        "agentRef": "discovery_agent",
        "artifactTypes": ["Problem Definition Canvas"],
        "dependsOnArtifacts": [],
        "usesSearch": False,
        "usesDocumentSearch": True,
        "instructionOverride": "",
    },
    {
        "id": "requirements",
        "step": "2",
        "title": "Requirements",
        "description": "The canvas becomes a research-ready procurement charter.",
        "agentApps": ["brief_builder_agent"],
        "agentRef": "brief_builder_agent",
        "artifactTypes": ["Procurement Research Charter"],
        "dependsOnArtifacts": ["Problem Definition Canvas"],
        "usesSearch": False,
        "usesDocumentSearch": True,
        "instructionOverride": "",
    },
    {
        "id": "research-planning",
        "step": "3",
        "title": "Research Planning",
        "description": "The charter becomes an intelligence collection plan.",
        "agentApps": ["research_planner_agent"],
        "agentRef": "research_planner_agent",
        "artifactTypes": ["Intelligence Collection Plan"],
        "dependsOnArtifacts": ["Procurement Research Charter"],
        "usesSearch": False,
        "usesDocumentSearch": True,
        "instructionOverride": "",
    },
    {
        "id": "market-research",
        "step": "4",
        "title": "Market Research",
        "description": "The research plan drives grounded market landscape work.",
        "agentApps": ["market_research_agent"],
        "agentRef": "market_research_agent",
        "artifactTypes": ["Market Landscape Canvas"],
        "dependsOnArtifacts": ["Intelligence Collection Plan"],
        "usesSearch": True,
        "usesDocumentSearch": True,
        "instructionOverride": "",
    },
    {
        "id": "solution-generation",
        "step": "5",
        "title": "Solution Generation",
        "description": "Market findings become a decision matrix of solution paths.",
        "agentApps": ["solution_architect_agent"],
        "agentRef": "solution_architect_agent",
        "artifactTypes": ["Solution Decision Matrix"],
        "dependsOnArtifacts": ["Market Landscape Canvas"],
        "usesSearch": False,
        "usesDocumentSearch": True,
        "instructionOverride": "",
    },
    {
        "id": "vendor-research",
        "step": "6",
        "title": "Vendor Research",
        "description": "The solution decision matrix focuses vendor evaluation.",
        "agentApps": ["vendor_intelligence_agent"],
        "agentRef": "vendor_intelligence_agent",
        "artifactTypes": ["Vendor Evaluation Scorecard"],
        "dependsOnArtifacts": ["Solution Decision Matrix"],
        "usesSearch": True,
        "usesDocumentSearch": True,
        "instructionOverride": "",
    },
    {
        "id": "evidence-review",
        "step": "7",
        "title": "Evidence Review",
        "description": "Evidence quality is checked before red-team review.",
        "agentApps": ["evidence_agent"],
        "agentRef": "evidence_agent",
        "artifactTypes": ["Evidence Review Notes"],
        "dependsOnArtifacts": ["Vendor Evaluation Scorecard"],
        "usesSearch": True,
        "usesDocumentSearch": True,
        "instructionOverride": "",
    },
    {
        "id": "red-team-review",
        "step": "8",
        "title": "Red Team Review",
        "description": "Assumptions, risks, and weak evidence are challenged.",
        "agentApps": ["red_team_agent"],
        "agentRef": "red_team_agent",
        "artifactTypes": ["Procurement Review Memo"],
        "dependsOnArtifacts": ["Evidence Review Notes"],
        "usesSearch": True,
        "usesDocumentSearch": True,
        "instructionOverride": "",
    },
    {
        "id": "leadership-package",
        "step": "9",
        "title": "Leadership Package",
        "description": "All artifacts are packaged for leadership decision and presentation.",
        "agentApps": ["executive_packaging_agent"],
        "agentRef": "executive_packaging_agent",
        "artifactTypes": ["Executive Decision Brief", "Leadership Presentation Deck"],
        "dependsOnArtifacts": ["Procurement Review Memo"],
        "usesSearch": False,
        "usesDocumentSearch": True,
        "instructionOverride": "",
    },
]


def normalize_stage(stage: dict[str, Any], index: int, previous_artifacts: list[str] | None = None) -> dict[str, Any]:
    stage_id = str(stage.get("id") or new_id("stage"))
    agent_ref = str(stage.get("agentRef") or (stage.get("agentApps") or [""])[0] or "")
    artifact_types = stage.get("artifactTypes")
    if not isinstance(artifact_types, list) or not artifact_types:
        artifact_types = ["Artifact"]
    artifact_types = [str(item).strip() or "Artifact" for item in artifact_types]
    depends_on = previous_artifacts if previous_artifacts is not None else stage.get("dependsOnArtifacts", [])
    if not isinstance(depends_on, list):
        depends_on = []
    return {
        "id": stage_id,
        "step": str(index + 1),
        "title": str(stage.get("title") or f"Stage {index + 1}"),
        "description": str(stage.get("description") or ""),
        "agentRef": agent_ref,
        "agentApps": [agent_ref] if agent_ref else [],
        "artifactTypes": artifact_types,
        "dependsOnArtifacts": [str(item).strip() for item in depends_on if str(item).strip()],
        "usesSearch": bool(stage.get("usesSearch")),
        "usesDocumentSearch": bool(stage.get("usesDocumentSearch", True)),
        "instructionOverride": str(stage.get("instructionOverride") or ""),
    }


def normalize_stages(stages: list[dict[str, Any]]) -> list[dict[str, Any]]:
    normalized: list[dict[str, Any]] = []
    previous_artifacts: list[str] = []
    for index, stage in enumerate(stages):
        item = normalize_stage(stage, index, previous_artifacts)
        normalized.append(item)
        previous_artifacts = item["artifactTypes"]
    return normalized


def default_template() -> dict[str, Any]:
    timestamp = now_iso()
    return {
        "id": "template-ayit-default",
        "name": "AYIT Default Procurement Workflow",
        "description": "Default linear AYIT procurement workflow.",
        "stages": normalize_stages(deepcopy(DEFAULT_STAGES)),
        "archivedAt": "",
        "createdAt": timestamp,
        "updatedAt": timestamp,
        "isDefault": True,
    }


def default_workspace(project_name: str | None = None) -> dict[str, Any]:
    project = deepcopy(DEFAULT_PROJECT)
    if project_name:
        project["name"] = project_name
    return {
        "project": project,
        "artifacts": [],
        "runs": [],
        "selectedSolutions": [],
        "agentPromptOverrides": {},
        "activeStageId": "discovery",
        "errors": {},
        "artifactChats": {},
        "artifactEditProposals": [],
    }


def ensure_seeded() -> None:
    _ensure_dirs()
    if not SETTINGS_PATH.exists():
        _write_json(SETTINGS_PATH, {"defaultTemplateId": "template-ayit-default", "lastOpenedProjectId": ""})
    if not _json_path(TEMPLATES_DIR, "template-ayit-default").exists():
        _write_json(_json_path(TEMPLATES_DIR, "template-ayit-default"), default_template())


def get_settings() -> dict[str, Any]:
    ensure_seeded()
    settings = _read_json(SETTINGS_PATH)
    return {
        "defaultTemplateId": str(settings.get("defaultTemplateId") or "template-ayit-default"),
        "lastOpenedProjectId": str(settings.get("lastOpenedProjectId") or ""),
    }


def save_settings(settings: dict[str, Any]) -> dict[str, Any]:
    current = get_settings()
    current.update({key: value for key, value in settings.items() if key in current})
    return _write_json(SETTINGS_PATH, current)


def list_templates(include_archived: bool = True) -> list[dict[str, Any]]:
    ensure_seeded()
    templates = _list_json(TEMPLATES_DIR)
    if not include_archived:
        templates = [template for template in templates if not template.get("archivedAt")]
    return sorted(templates, key=lambda item: (bool(item.get("archivedAt")), item.get("name", "")))


def get_template(template_id: str) -> dict[str, Any]:
    ensure_seeded()
    return _read_json(_json_path(TEMPLATES_DIR, template_id))


def save_template(template: dict[str, Any]) -> dict[str, Any]:
    ensure_seeded()
    template_id = str(template.get("id") or new_id("template"))
    existing: dict[str, Any] = {}
    try:
        existing = get_template(template_id)
    except FileNotFoundError:
        pass
    timestamp = now_iso()
    record = {
        "id": template_id,
        "name": str(template.get("name") or existing.get("name") or "Untitled workflow"),
        "description": str(template.get("description") or existing.get("description") or ""),
        "stages": normalize_stages(template.get("stages") if isinstance(template.get("stages"), list) else []),
        "archivedAt": str(template.get("archivedAt") or existing.get("archivedAt") or ""),
        "createdAt": str(existing.get("createdAt") or template.get("createdAt") or timestamp),
        "updatedAt": timestamp,
        "isDefault": bool(template.get("isDefault") or existing.get("isDefault")),
    }
    if not record["stages"]:
        record["stages"] = normalize_stages(deepcopy(DEFAULT_STAGES))
    _write_json(_json_path(TEMPLATES_DIR, template_id), record)
    if record["isDefault"]:
        set_default_template(template_id)
        record["isDefault"] = True
    return get_template(template_id)


def duplicate_template(template_id: str, name: str | None = None) -> dict[str, Any]:
    source = get_template(template_id)
    clone = deepcopy(source)
    timestamp = now_iso()
    clone.update(
        {
            "id": new_id("template"),
            "name": name or f"{source.get('name', 'Workflow')} Copy",
            "archivedAt": "",
            "createdAt": timestamp,
            "updatedAt": timestamp,
            "isDefault": False,
        }
    )
    return _write_json(_json_path(TEMPLATES_DIR, clone["id"]), clone)


def set_default_template(template_id: str) -> dict[str, Any]:
    selected = get_template(template_id)
    for template in list_templates(include_archived=True):
        path = _json_path(TEMPLATES_DIR, template["id"])
        template["isDefault"] = template["id"] == template_id
        template["updatedAt"] = now_iso()
        _write_json(path, template)
    save_settings({"defaultTemplateId": template_id})
    selected["isDefault"] = True
    return selected


def delete_template(template_id: str) -> None:
    settings = get_settings()
    if settings["defaultTemplateId"] == template_id:
        raise ValueError("Cannot delete the default workflow template.")
    _json_path(TEMPLATES_DIR, template_id).unlink(missing_ok=True)


def archive_template(template_id: str, archived: bool = True) -> dict[str, Any]:
    template = get_template(template_id)
    if template.get("isDefault") and archived:
        raise ValueError("Cannot archive the default workflow template.")
    template["archivedAt"] = now_iso() if archived else ""
    template["updatedAt"] = now_iso()
    return _write_json(_json_path(TEMPLATES_DIR, template_id), template)


def _agent_artifact_types(agent: dict[str, Any], fallback: list[str] | None = None) -> list[str]:
    artifact_types = agent.get("artifactTypes")
    if not isinstance(artifact_types, list) or not artifact_types:
        artifact_types = fallback or ["Artifact"]
    return [str(item).strip() or "Artifact" for item in artifact_types]


def _agent_text(agent: dict[str, Any], existing: dict[str, Any], base: dict[str, Any], key: str, default: str = "") -> str:
    if key in agent:
        return str(agent.get(key) or "")
    if key in existing:
        return str(existing.get(key) or "")
    return str(base.get(key) or default)


def get_builtin_agent_override(agent_id: str) -> dict[str, Any]:
    return _read_json(_json_path(BUILTIN_AGENT_OVERRIDES_DIR, agent_id))


def save_builtin_agent_override(agent_id: str, agent: dict[str, Any], base_agent: dict[str, Any]) -> dict[str, Any]:
    _ensure_dirs()
    existing: dict[str, Any] = {}
    try:
        existing = get_builtin_agent_override(agent_id)
    except FileNotFoundError:
        pass
    timestamp = now_iso()
    artifact_types = _agent_artifact_types(agent, existing.get("artifactTypes") or base_agent.get("artifactTypes") or ["Artifact"])
    name = _agent_text(agent, existing, base_agent, "name", agent_id).strip() or str(base_agent.get("name") or agent_id)
    record = {
        "id": agent_id,
        "kind": "builtin",
        "name": name,
        "description": _agent_text(agent, existing, base_agent, "description"),
        "instruction": _agent_text(agent, existing, base_agent, "instruction"),
        "usesSearch": bool(agent.get("usesSearch", existing.get("usesSearch", base_agent.get("usesSearch", False)))),
        "usesDocumentSearch": bool(agent.get("usesDocumentSearch", existing.get("usesDocumentSearch", base_agent.get("usesDocumentSearch", True)))),
        "artifactTypes": artifact_types,
        "archivedAt": "",
        "createdAt": str(existing.get("createdAt") or timestamp),
        "updatedAt": timestamp,
        "isOverridden": True,
    }
    return _write_json(_json_path(BUILTIN_AGENT_OVERRIDES_DIR, agent_id), record)


def delete_builtin_agent_override(agent_id: str) -> None:
    _json_path(BUILTIN_AGENT_OVERRIDES_DIR, agent_id).unlink(missing_ok=True)


def apply_builtin_agent_overrides(agents: list[dict[str, Any]]) -> list[dict[str, Any]]:
    _ensure_dirs()
    merged: list[dict[str, Any]] = []
    for agent in agents:
        base = {**agent, "isOverridden": False}
        try:
            override = get_builtin_agent_override(str(agent.get("id") or ""))
        except FileNotFoundError:
            merged.append(base)
            continue
        merged.append(
            {
                **base,
                **override,
                "id": base["id"],
                "kind": "builtin",
                "archivedAt": "",
                "isOverridden": True,
            }
        )
    return sorted(merged, key=lambda item: item.get("name", ""))


def list_custom_agents(include_archived: bool = True) -> list[dict[str, Any]]:
    agents = _list_json(CUSTOM_AGENTS_DIR)
    if not include_archived:
        agents = [agent for agent in agents if not agent.get("archivedAt")]
    return sorted(agents, key=lambda item: (bool(item.get("archivedAt")), item.get("name", "")))


def get_custom_agent(agent_id: str) -> dict[str, Any]:
    return _read_json(_json_path(CUSTOM_AGENTS_DIR, agent_id))


def save_custom_agent(agent: dict[str, Any]) -> dict[str, Any]:
    _ensure_dirs()
    agent_id = str(agent.get("id") or new_id("agent"))
    existing: dict[str, Any] = {}
    try:
        existing = get_custom_agent(agent_id)
    except FileNotFoundError:
        pass
    timestamp = now_iso()
    record = {
        "id": agent_id,
        "kind": "custom",
        "name": str(agent.get("name") or existing.get("name") or "Custom Agent"),
        "description": str(agent.get("description") or existing.get("description") or ""),
        "instruction": str(agent.get("instruction") or existing.get("instruction") or ""),
        "usesSearch": bool(agent.get("usesSearch", existing.get("usesSearch", False))),
        "usesDocumentSearch": bool(agent.get("usesDocumentSearch", existing.get("usesDocumentSearch", True))),
        "artifactTypes": _agent_artifact_types(agent, existing.get("artifactTypes") or ["Artifact"]),
        "archivedAt": str(agent.get("archivedAt") or existing.get("archivedAt") or ""),
        "createdAt": str(existing.get("createdAt") or agent.get("createdAt") or timestamp),
        "updatedAt": timestamp,
    }
    return _write_json(_json_path(CUSTOM_AGENTS_DIR, agent_id), record)


def delete_custom_agent(agent_id: str) -> None:
    _json_path(CUSTOM_AGENTS_DIR, agent_id).unlink(missing_ok=True)


def archive_custom_agent(agent_id: str, archived: bool = True) -> dict[str, Any]:
    agent = get_custom_agent(agent_id)
    agent["archivedAt"] = now_iso() if archived else ""
    agent["updatedAt"] = now_iso()
    return _write_json(_json_path(CUSTOM_AGENTS_DIR, agent_id), agent)


def list_projects(include_archived: bool = True) -> list[dict[str, Any]]:
    ensure_seeded()
    projects = _list_json(PROJECTS_DIR)
    if not include_archived:
        projects = [project for project in projects if not project.get("archivedAt")]
    return sorted(projects, key=lambda item: (not bool(item.get("archivedAt")), item.get("updatedAt", "")), reverse=True)


def get_project(project_id: str) -> dict[str, Any]:
    ensure_seeded()
    return _read_json(_json_path(PROJECTS_DIR, project_id))


def save_project(project: dict[str, Any]) -> dict[str, Any]:
    ensure_seeded()
    project_id = str(project.get("id") or new_id("project"))
    existing: dict[str, Any] = {}
    try:
        existing = get_project(project_id)
    except FileNotFoundError:
        pass
    timestamp = now_iso()
    workspace = project.get("workspace") if isinstance(project.get("workspace"), dict) else default_workspace(project.get("name"))
    workspace_project = workspace.get("project") if isinstance(workspace.get("project"), dict) else {}
    name = str(project.get("name") or workspace_project.get("name") or existing.get("name") or "Untitled project")
    workspace["project"] = {**deepcopy(DEFAULT_PROJECT), **workspace_project, "name": name}
    workflow_snapshot = project.get("workflowSnapshot") if isinstance(project.get("workflowSnapshot"), dict) else existing.get("workflowSnapshot")
    if not workflow_snapshot:
        workflow_snapshot = deepcopy(get_template(get_settings()["defaultTemplateId"]))
    workflow_snapshot["stages"] = normalize_stages(workflow_snapshot.get("stages") if isinstance(workflow_snapshot.get("stages"), list) else [])
    record = {
        "id": project_id,
        "name": name,
        "description": str(project.get("description") or existing.get("description") or ""),
        "templateId": str(project.get("templateId") or existing.get("templateId") or workflow_snapshot.get("id") or ""),
        "workflowSnapshot": workflow_snapshot,
        "workspace": workspace,
        "archivedAt": str(project.get("archivedAt") or existing.get("archivedAt") or ""),
        "createdAt": str(existing.get("createdAt") or project.get("createdAt") or timestamp),
        "updatedAt": timestamp,
    }
    saved = _write_json(_json_path(PROJECTS_DIR, project_id), record)
    save_settings({"lastOpenedProjectId": project_id})
    return saved


def create_project(name: str | None = None, template_id: str | None = None, workspace: dict[str, Any] | None = None) -> dict[str, Any]:
    template = deepcopy(get_template(template_id or get_settings()["defaultTemplateId"]))
    project_name = name or (workspace or {}).get("project", {}).get("name") or "Untitled project"
    record = {
        "id": new_id("project"),
        "name": project_name,
        "templateId": template["id"],
        "workflowSnapshot": {**template, "isDefault": False},
        "workspace": workspace or default_workspace(project_name),
    }
    return save_project(record)


def duplicate_project(project_id: str, name: str | None = None) -> dict[str, Any]:
    source = get_project(project_id)
    clone = deepcopy(source)
    timestamp = now_iso()
    clone.update(
        {
            "id": new_id("project"),
            "name": name or f"{source.get('name', 'Project')} Copy",
            "archivedAt": "",
            "createdAt": timestamp,
            "updatedAt": timestamp,
        }
    )
    clone["workspace"]["project"]["name"] = clone["name"]
    return save_project(clone)


def archive_project(project_id: str, archived: bool = True) -> dict[str, Any]:
    project = get_project(project_id)
    project["archivedAt"] = now_iso() if archived else ""
    project["updatedAt"] = now_iso()
    return _write_json(_json_path(PROJECTS_DIR, project_id), project)


def delete_project(project_id: str) -> None:
    _json_path(PROJECTS_DIR, project_id).unlink(missing_ok=True)
    settings = get_settings()
    if settings["lastOpenedProjectId"] == project_id:
        remaining = [project for project in list_projects(include_archived=False) if project["id"] != project_id]
        save_settings({"lastOpenedProjectId": remaining[0]["id"] if remaining else ""})


def export_project_record(project_id: str, documents: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    project = get_project(project_id)
    exported = deepcopy(project)
    exported["documentMetadata"] = documents or []
    return exported


def import_project_record(payload: dict[str, Any]) -> dict[str, Any]:
    project = deepcopy(payload.get("project") if isinstance(payload.get("project"), dict) else payload)
    project["id"] = new_id("project")
    project["name"] = str(project.get("name") or project.get("workspace", {}).get("project", {}).get("name") or "Imported project")
    project["archivedAt"] = ""
    project["createdAt"] = now_iso()
    project["updatedAt"] = now_iso()
    return save_project(project)
