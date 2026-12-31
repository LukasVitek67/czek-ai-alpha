"""Agenti pro Harbor (https://harborframework.com): czek-ai (OpenCode 1.19.5 + czek-guard + pokyny a skills appky) a stejně spuštěné čisté OpenCode.

    harbor run -p <tb>/tasks --agent czek_agent:CzekAi --model bench/qwen4-35b ...
Prostředí na hostiteli: CZEK_TARBALL (src, skills, bench, package.json), BENCH_BASE (adresa proxy z kontejneru), BENCH_TOKEN, BENCH_MODEL.
"""
import os
import shlex
import uuid
from typing import override

from harbor.agents.installed.base import with_prompt_template
from harbor.agents.installed.opencode import OpenCode
from harbor.environments.base import BaseEnvironment
from harbor.models.agent.context import AgentContext


class CzekAi(OpenCode):
    ARM = "czek"

    @staticmethod
    @override
    def name() -> str:
        return "czek-ai"

    @override
    async def install(self, environment: BaseEnvironment) -> None:
        self._version = "1.19.5"
        await super().install(environment)
        await environment.upload_file(os.environ["CZEK_TARBALL"], "/tmp/czek.tgz")
        await self.exec_as_root(environment, command="mkdir -p /opt/czek && tar -xzf /tmp/czek.tgz -C /opt/czek && chmod -R a+rX /opt/czek && rm -f /tmp/czek.tgz")
        # balík, který si OpenCode jinak stahuje do nastavení při prvním startu: DeepSWE pouští agenta bez internetu
        await self.exec_as_agent(environment, command="[ -f ~/.nvm/nvm.sh ] && . ~/.nvm/nvm.sh; mkdir -p /tmp/czek-nm && cd /tmp/czek-nm && npm init -y >/dev/null && npm i --no-audit --no-fund @opencode-ai/plugin@1.19.5")

    @override
    @with_prompt_template
    async def run(self, instruction: str, environment: BaseEnvironment, context: AgentContext) -> None:
        path = f"/tmp/zadani-{uuid.uuid4().hex}.txt"
        await self._upload_config_text(environment, content=instruction, remote_path=path, filename="zadani.txt")
        base = f"{os.environ['BENCH_BASE']}/{self.ARM}/{uuid.uuid4().hex[:12]}/v1"
        out = shlex.quote((self.environment_logs_dir / "bench").as_posix())
        await self.exec_as_agent(
            environment,
            command=f"[ -f ~/.nvm/nvm.sh ] && . ~/.nvm/nvm.sh; node /opt/czek/bench/harbor/run.mjs {self.ARM} {path} {base} {out} 2>&1",
            env={"BENCH_TOKEN": os.environ["BENCH_TOKEN"], "BENCH_MODEL": os.environ.get("BENCH_MODEL", "model")},
        )

    @override
    def populate_context_post_run(self, context: AgentContext) -> None:
        return None


class PlainOpenCode(CzekAi):
    ARM = "opencode"

    @staticmethod
    @override
    def name() -> str:
        return "opencode-plain"
