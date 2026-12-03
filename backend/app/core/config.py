from __future__ import annotations

import os
from ipaddress import IPv4Network, IPv6Network, ip_network
from pathlib import Path
from typing import Literal

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# 优先读取仓库根目录 .env，其次读取 backend/.env
_ROOT_ENV = Path(__file__).resolve().parents[3] / ".env"
_LOCAL_ENV = Path(__file__).resolve().parents[2] / ".env"

DEV_JWT_SECRET = "sceneflow-dev-jwt-secret-change-in-prod-32b"
# 仓库中出现过的示例值，生产环境一律视为未配置
_KNOWN_WEAK_SECRETS = {DEV_JWT_SECRET, "change-me-in-production", "changeme", "secret"}
MIN_PROD_SECRET_LENGTH = 32


def _env_files() -> list[str]:
    # 测试设置 SCENEFLOW_IGNORE_DOTENV=1：不读开发者本机 .env，测试结果不受本地配置影响，
    # 也绝不会拿到真实模型密钥（CI 与测试不调用模型）
    if os.environ.get("SCENEFLOW_IGNORE_DOTENV"):
        return []
    return [str(_ROOT_ENV), str(_LOCAL_ENV)]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=_env_files(),
        env_file_encoding="utf-8",
        extra="ignore",
        # 空字符串视为未设置：docker-compose 用 ${VAR:-} 透传可选项，未配置时回落到这里的默认值，
        # 默认值只维护一处（否则 int 项会因空串解析失败）
        env_ignore_empty=True,
    )

    # 运行环境：dev 允许内置默认密钥以便 clone 即跑；prod 强制安全配置
    app_env: Literal["dev", "prod"] = "dev"
    log_level: str = "INFO"

    # 允许跨域的前端来源（逗号分隔）。Docker 部署经 Nginx 同源访问，仅本地开发需要
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173,http://127.0.0.1:8080,http://localhost:8080"

    # 数据库
    database_url: str = "postgresql+asyncpg://sceneflow:sceneflow_dev@127.0.0.1:5432/sceneflow"

    # MinIO / S3 对象存储
    minio_endpoint: str = "http://127.0.0.1:9000"
    minio_public_url: str = "http://127.0.0.1:9000"
    minio_access_key: str = "minioadmin"
    minio_secret_key: str = "minioadmin123"
    minio_bucket: str = "media"

    # 样例场地底图来源目录：启动时幂等预置到对象存储 samples/（Docker 中经只读挂载提供）
    sample_assets_dir: str = str(Path(__file__).resolve().parents[3] / "public" / "images" / "layout-reference")

    # JWT 鉴权
    jwt_secret: str = DEV_JWT_SECRET
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 10080

    # AI 对话（OpenAI 兼容协议）
    llm_base_url: str = "https://api.openai.com/v1"
    llm_api_key: str = ""
    llm_model: str = "gpt-4o-mini"
    llm_vision_model: str = "gpt-4o-mini"

    # 图像理解（未单独配置时复用 LLM 视觉模型）
    vision_base_url: str = ""
    vision_api_key: str = ""
    vision_model: str = ""

    # 场景生图
    img_gen_provider: str = "openai"
    img_gen_base_url: str = ""
    img_gen_api_key: str = ""
    img_gen_model: str = "gpt-image-2.6"

    # 模型来源：auto = 配置了 LLM_API_KEY 用真实模型，否则进入演示模式（mock）
    ai_provider: Literal["auto", "openai", "mock"] = "auto"
    # 结构化输出方式：json_schema = 服务端强约束（推荐）；prompt = 仅靠提示词约束（兼容不支持的服务商）
    llm_structured_output: Literal["json_schema", "prompt"] = "json_schema"
    # 演示模式流式输出的逐帧间隔（毫秒），让打字效果自然
    mock_stream_delay_ms: int = 15

    # AI 调用限流（每小时次数；访客更严格）
    quota_chat_guest_per_hour: int = 30
    quota_chat_account_per_hour: int = 120
    quota_vision_guest_per_hour: int = 10
    quota_vision_account_per_hour: int = 40
    quota_scene_guest_per_hour: int = 5
    quota_scene_account_per_hour: int = 20

    # 认证接口限流（按客户端 IP / 邮箱计数，见 app/services/auth_limits.py）
    auth_login_fail_per_email: int = 5  # 同一邮箱窗口内登录失败次数（不论来源 IP）
    auth_login_per_ip: int = 30  # 同一 IP 窗口内登录尝试次数（成功 + 失败）
    auth_login_window_minutes: int = 15
    auth_register_per_ip_per_hour: int = 5
    auth_anon_create_per_ip_per_hour: int = 20  # 只计新建访客档案；已有凭证重新登录不计
    # 受信反向代理网段（逗号分隔）：仅当直接对端在其中时采用 X-Real-IP，否则用对端地址
    trusted_proxy_cidrs: str = "127.0.0.1/32,::1/128,172.16.0.0/12,10.0.0.0/8,192.168.0.0/16"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def trusted_proxy_networks(self) -> list[IPv4Network | IPv6Network]:
        return [ip_network(c.strip(), strict=False) for c in self.trusted_proxy_cidrs.split(",") if c.strip()]

    @model_validator(mode="after")
    def _require_strong_secret_in_prod(self) -> Settings:
        if self.app_env == "prod":
            secret = self.jwt_secret.strip()
            if secret in _KNOWN_WEAK_SECRETS or len(secret) < MIN_PROD_SECRET_LENGTH:
                raise ValueError(
                    f"APP_ENV=prod 时必须设置 JWT_SECRET 为至少 {MIN_PROD_SECRET_LENGTH} 位的随机字符串，"
                    "不能使用仓库中的示例值"
                )
        return self

    @model_validator(mode="after")
    def _validate_trusted_proxies(self) -> Settings:
        # 启动时即解析，配置写错直接拒绝启动，而不是每个请求都报错
        try:
            _ = self.trusted_proxy_networks
        except ValueError as exc:
            raise ValueError(f"TRUSTED_PROXY_CIDRS 格式错误：{exc}") from exc
        return self


settings = Settings()
