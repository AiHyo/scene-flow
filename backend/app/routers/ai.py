from __future__ import annotations

from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai import service
from app.ai.providers import ai_mode
from app.ai.scene_prompt import SceneOptions, build_scene_prompt, vision_question
from app.core.database import get_db
from app.core.deps import get_current_user
from app.core.errors import BadRequest
from app.models.profile import Profile
from app.routers.ai_plan import check_project_size
from app.schemas.common import CamelModel

router = APIRouter(prefix="/api/v1/ai", tags=["ai"])


# 识图与生图的提示词由后端组装（app/ai/scene_prompt.py），客户端只发数据：
# 旧字段 question / prompt 及任何未知字段一律 422


class VisionRequestIn(CamelModel):
    model_config = ConfigDict(extra="forbid")

    url: str = Field(min_length=1, max_length=2048)


class VisionRequestOut(CamelModel):
    task_id: str


class VisionResultIn(CamelModel):
    task_id: str = Field(min_length=1, max_length=64)


class VisionResultOut(CamelModel):
    ret_code: int
    description: str


class SceneOptionsIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # 前端 resolveSceneStyle 解析后的风格；先去首尾空白再校验，纯空白 422
    style: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    density: Literal["simple", "medium", "rich"] = "medium"
    tags: list[Annotated[str, Field(max_length=20)]] = Field(default_factory=list, max_length=12)
    extra: str = Field(default="", max_length=300)


class SceneSubmitIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    project: dict[str, Any]
    options: SceneOptionsIn
    image_list: list[dict[str, str]] = Field(min_length=1)
    resolution: str | None = None
    aspect_ratio: str | None = None


class SceneQueryIn(BaseModel):
    task_id: str = Field(min_length=1, max_length=64)


class AIStatusOut(CamelModel):
    mode: str  # live | demo


@router.get("/status", response_model=AIStatusOut)
async def ai_status() -> AIStatusOut:
    """当前 AI 运行模式：live（真实模型）/ demo（未配置密钥，使用预置示例）"""
    return AIStatusOut(mode=ai_mode())


@router.post("/vision/request", response_model=VisionRequestOut)
async def vision_request(
    body: VisionRequestIn,
    user: Profile = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> VisionRequestOut:
    """提交场地图像理解任务"""
    task_id = await service.submit_vision(db, user, vision_question(), body.url)
    return VisionRequestOut(task_id=task_id)


@router.post("/vision/result", response_model=VisionResultOut)
async def vision_result(
    body: VisionResultIn,
    user: Profile = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> VisionResultOut:
    """查询图像理解任务结果（0 成功，1 处理中，-1 失败）"""
    ret_code, description = await service.query_vision(db, user, body.task_id)
    return VisionResultOut(ret_code=ret_code, description=description)


@router.post("/scene/submit")
async def scene_submit(
    body: SceneSubmitIn,
    user: Profile = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """提交场景布置生图任务（底图须为本站上传图片或内置样例场地）。
    提示词由后端按项目快照与布置选项组装，并随响应返回（前端写入生成快照便于排查）"""
    check_project_size(body.project)
    refs = [it["image"].strip() for it in body.image_list if isinstance(it.get("image"), str) and it["image"].strip()]
    if not refs:
        raise BadRequest("缺少有效的场地底图")
    o = body.options
    prompt = build_scene_prompt(
        body.project, SceneOptions(style=o.style, density=o.density, tags=o.tags, extra=o.extra)
    )
    result = await service.submit_scene(db, user, prompt, refs, body.resolution, body.aspect_ratio)
    return {**result, "prompt": prompt}


@router.post("/scene/query")
async def scene_query(
    body: SceneQueryIn,
    user: Profile = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """查询场景生图任务状态"""
    return await service.query_scene(db, user, body.task_id)
