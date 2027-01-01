"""Local rooms may own one remote thread per AI for All provider."""
from contextlib import asynccontextmanager, contextmanager
from contextvars import ContextVar
from dataclasses import asdict, dataclass, field


@dataclass
class Thread:
    thread_id: str = ""
    turn: int = 0


@dataclass
class Room:
    conv_id: str
    has_history: bool = False
    model: str = ""  # Only set when AI for All started the conversation.
    threads: dict[str, Thread] = field(default_factory=dict)
    history: list[dict] = field(default_factory=list)
    instruction: str = ""

    @classmethod
    def restore(cls, conv_id, binding, has_history=False):
        pinned = binding.get("model", "")
        threads = {name: Thread(**data) for name, data in binding.get("threads", {}).items()}
        if pinned and binding.get("thread_id"):  # Earlier single-thread documents.
            threads[pinned] = Thread(binding["thread_id"], binding.get("turn", 0))
        return cls(conv_id, has_history or bool(threads), pinned, threads)

    def select(self, model):
        if not self.has_history and not self.model:
            self.model = model
        return self.threads.setdefault(self.model or model, Thread())

    def binding(self):
        threads = {name: asdict(thread) for name, thread in self.threads.items() if thread.thread_id}
        if not threads:
            return {}
        return {"ai4all": {"threads": threads, **({"model": self.model} if self.model else {})}}


current_room: ContextVar[Room | None] = ContextVar("ai4all_room", default=None)


def request_room(reason):
    if reason.startswith("chat:") or reason in ("stock_analysis:chat", "novel_studio:generate"):
        return current_room.get()
    return None


def room_metadata():
    room = current_room.get()
    return {"ai4all_model": room.model} if room and room.model and room.binding() else {}


def room_config(config):
    room = current_room.get()
    if room and room.model:
        return {**config, "type": "ai4all", "model": room.model, "model_type": "chat"}
    return config


@contextmanager
def room_scope(room):
    token = current_room.set(room)
    try:
        yield room
    finally:
        current_room.reset(token)


@asynccontextmanager
async def chat_room(conv_id, no_history, has_history=False):
    room = None
    if not no_history:
        from services.history import get_room_binding
        binding = await get_room_binding(conv_id) if conv_id else {}
        room = Room.restore(conv_id, binding, has_history)
    with room_scope(room):
        yield room
