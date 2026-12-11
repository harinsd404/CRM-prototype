from app.core import store, templates
from app.core.errors import BadRequest, Conflict, NotFound
from app.core.state import RunState
from app.core.templates import ProfileConflict, TemplateNameTaken, TemplateOut, get_template


def _started_version(run: RunState, base: TemplateOut) -> int | None:
    return run.input.profile_version if run.input.template_id == base.id else None


def _save(run: RunState, name: str, base: TemplateOut | None, user_id: int) -> TemplateOut:
    templates.check_name_free(name, exclude_id=base.id if base else None)
    data = templates.template_data_from_run(run, name, base)
    if base is None:
        return templates.create_template(data, user_id, source="run")
    base_version = _started_version(run, base)
    if base_version is not None and base_version != base.profile_version:
        if run.input.product_profile == templates.profile_at(base.id, base_version):
            data.profile = None
    saved = templates.update_template(base.id, data, user_id, source="run", base_version=base_version)
    assert saved is not None
    return saved


def save_as_template(run: RunState, template_id: int | None, name: str | None, user_id: int) -> TemplateOut:
    base = None
    if template_id is not None:
        base = get_template(template_id)
        if base is None:
            raise NotFound(f"템플릿을 찾을 수 없습니다: {template_id}")
    name = (name or "").strip() or (base.name if base else "")
    if not name:
        raise BadRequest("새 템플릿 이름을 적어 주세요.")
    try:
        saved = _save(run, name, base, user_id)
    except TemplateNameTaken as e:
        raise Conflict(str(e)) from e
    except ProfileConflict as e:
        raise Conflict(f"{e} 이 실행에서 고친 규칙으로 덮어쓰면 그 내용이 사라집니다. 새 템플릿으로 저장해 주세요.") from e

    version = saved.profile_version if saved.profile == run.input.product_profile else run.input.profile_version
    if (run.input.template_id, run.input.profile_version) != (saved.id, version):

        def link(fresh: RunState) -> None:
            fresh.input.template_id, fresh.input.profile_version = saved.id, version

        store.mutate_run(run.id, link)
    return saved
