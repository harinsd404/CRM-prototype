from typing import Any

from fastapi import FastAPI
from fastapi.openapi.utils import get_openapi
from pydantic import BaseModel, Field, create_model
from pydantic.json_schema import models_json_schema

from app.core.state import Option, SlotState
from app.steps.copy import CopyOption
from app.steps.image import ImageOption
from app.steps.pod import PodOption, PodPlanItem

_REF = "#/components/schemas/{model}"


def _step_state(name: str, content: type[BaseModel]) -> type[BaseModel]:
    option = create_model(f"{name}StepOption", __base__=Option, content=(content, ...))
    slot = create_model(
        f"{name}Slot",
        __base__=SlotState,
        options=(list[option], []),
        edited=(option | None, None),
        kept_edits=(dict[int, option], {}),
    )
    return create_model(f"{name}StepState", slots=(dict[str, slot], {}))


RunSteps = create_model(
    "RunSteps",
    pod=(_step_state("Pod", PodOption), ...),
    copy_=(_step_state("Copy", CopyOption), Field(alias="copy")),
    image=(_step_state("Image", ImageOption), ...),
)


def _refs(node: Any) -> set[str]:
    if isinstance(node, dict):
        found = {node["$ref"].rsplit("/", 1)[-1]} if isinstance(node.get("$ref"), str) else set()
        return found.union(*(_refs(value) for value in node.values()))
    if isinstance(node, list):
        return set().union(*(_refs(value) for value in node))
    return set()


def _reachable(components: dict[str, Any], roots: set[str]) -> set[str]:
    seen: set[str] = set()
    todo = list(roots)
    while todo:
        name = todo.pop()
        if name in seen or name not in components:
            continue
        seen.add(name)
        todo.extend(_refs(components[name]))
    return seen


def _require_response_fields(schema: dict[str, Any]) -> None:
    components = schema["components"]["schemas"]
    request_roots = {
        ref
        for path in schema.get("paths", {}).values()
        for operation in path.values()
        if isinstance(operation, dict)
        for ref in _refs(operation.get("requestBody", {}))
    }
    keep = _reachable(components, request_roots) | _reachable(components, {"PodOption", "CopyOption", "ImageOption"})
    for name, definition in components.items():
        if name not in keep and "properties" in definition:
            definition["required"] = list(definition["properties"])


def _typed(schema: dict[str, Any]) -> dict[str, Any]:
    _, extra = models_json_schema([(RunSteps, "serialization"), (PodPlanItem, "validation")], ref_template=_REF)
    components = schema.setdefault("components", {}).setdefault("schemas", {})
    for name, definition in extra.get("$defs", {}).items():
        components.setdefault(name, definition)

    components["RunState"]["properties"]["steps"] = {"$ref": _REF.format(model="RunSteps")}
    page_edit = components.get("PageEdit", {}).get("properties", {})
    if "items" in page_edit:
        page_edit["items"] = {
            "anyOf": [{"type": "array", "items": {"$ref": _REF.format(model="PodPlanItem")}}, {"type": "null"}]
        }
    _require_response_fields(schema)
    return schema


def install(app: FastAPI) -> None:
    def openapi() -> dict[str, Any]:
        if app.openapi_schema is None:
            app.openapi_schema = _typed(
                get_openapi(title=app.title, version=app.version, routes=app.routes, description=app.description)
            )
        return app.openapi_schema

    app.openapi = openapi  # type: ignore[method-assign]
