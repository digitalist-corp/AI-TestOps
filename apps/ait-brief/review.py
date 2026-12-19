"""#211 approval gate: LangGraph interrupt + SqliteSaver checkpoint + SQLite outbox.

The first decision per request_id wins (PRIMARY KEY + INSERT OR IGNORE), so duplicate,
late, concurrent or post-restart signals never save twice or override a rejection.
Local outbox only; nothing is sent to a real server.
"""

import hashlib
import json
import sqlite3
import threading
from typing import TypedDict
from uuid import uuid4

from langgraph.checkpoint.sqlite import SqliteSaver
from langgraph.graph import END, START, StateGraph
from langgraph.types import Command, interrupt

DECISIONS = {"approve", "reject", "cancel", "expire"}
STATUS = {
    "approve": "APPROVED",
    "reject": "REJECTED",
    "cancel": "CANCELLED",
    "expire": "EXPIRED",
    "stale": "STALE",  # approved, but the latest result changed: nothing saved
}


class State(TypedDict, total=False):
    card: dict
    saved: bool
    by: str


class Review:
    def __init__(self, path):
        self._db = sqlite3.connect(
            path, timeout=30, isolation_level=None, check_same_thread=False
        )
        self._db.execute(
            "CREATE TABLE IF NOT EXISTS review_decisions"
            " (request_id TEXT PRIMARY KEY, decision TEXT NOT NULL, card TEXT)"
        )
        # One agent judgment per (request, user, preference); decisions above stay shared per request.
        self._db.execute(
            "CREATE TABLE IF NOT EXISTS review_judgments (request_id TEXT NOT NULL,"
            " user_hash TEXT NOT NULL, pref TEXT NOT NULL, card TEXT NOT NULL,"
            " PRIMARY KEY (request_id, user_hash, pref))"
        )
        saver = SqliteSaver(sqlite3.connect(path, timeout=30, check_same_thread=False))
        graph = StateGraph(State)
        graph.add_node("review", self._review)
        graph.add_edge(START, "review")
        graph.add_edge("review", END)
        self._graph = graph.compile(checkpointer=saver)
        self._lock = (
            threading.Lock()
        )  # in-process; cross-process safety comes from the PK

    def _review(self, state, config):
        answer = interrupt(state["card"])  # pauses here until resume()
        decision = answer["decision"]
        save = decision == "approve" and answer["current"]
        cur = self._db.execute(
            "INSERT OR IGNORE INTO review_decisions VALUES (?, ?, ?)",
            (
                config["configurable"]["thread_id"],
                "stale" if decision == "approve" and not save else decision,
                json.dumps(state["card"], ensure_ascii=False) if save else None,
            ),
        )
        # "by" lets a caller tell its own run from a finished state replayed to a late racer
        return {"saved": save and cur.rowcount == 1, "by": answer["by"]}

    def start(self, request_id, card):
        if not isinstance(card, dict):
            raise TypeError("card must be a dict")
        json.dumps(card)  # reject non-JSON cards before they reach the checkpoint
        cfg = {"configurable": {"thread_id": request_id}}
        with self._lock:
            if not self._graph.get_state(cfg).values:
                self._graph.invoke({"card": card}, cfg)
            state = self._graph.get_state(cfg)
            return state.values["card"] if state.interrupts else None

    def resume(self, request_id, decision, authorized, current):
        if decision not in DECISIONS:
            raise ValueError(f"unknown decision: {decision}")
        cfg = {"configurable": {"thread_id": request_id}}
        with self._lock:
            state = self._graph.get_state(cfg)
            if not state.interrupts:
                return False  # never started, or already decided
            card = state.values["card"]
            # Re-read permission and latest result right before deciding.
            # A caller without permission never closes the request: it stays pending for the PM.
            if not authorized(card):
                return False
            fresh = decision != "approve" or bool(current(card))
            by = uuid4().hex
            out = self._graph.invoke(
                Command(resume={"decision": decision, "current": fresh, "by": by}), cfg
            )
            return bool(out.get("saved")) and out.get("by") == by

    def status(self, request_id):
        """None if unknown, else {"status", "saved", "card"} — survives restarts."""
        state = self._graph.get_state({"configurable": {"thread_id": request_id}})
        if not state.values:
            return None
        row = self._db.execute(
            "SELECT decision, card FROM review_decisions WHERE request_id = ?",
            (request_id,),
        ).fetchone()
        return {
            "status": STATUS[row[0]] if row else "PENDING",
            "saved": bool(row and row[1] is not None),
            "card": state.values["card"],
        }

    def remember(self, request_id, user, pref, card):
        """Store a judgment; the first one wins. Only the user key's hash is kept."""
        self._db.execute(
            "INSERT OR IGNORE INTO review_judgments VALUES (?, ?, ?, ?)",
            (request_id, _hash(user), pref, json.dumps(card, ensure_ascii=False)),
        )

    def recall(self, request_id, user, pref):
        row = self._db.execute(
            "SELECT card FROM review_judgments WHERE request_id = ? AND user_hash = ? AND pref = ?",
            (request_id, _hash(user), pref),
        ).fetchone()
        return json.loads(row[0]) if row else None

    def count(self):
        return self._db.execute(
            "SELECT COUNT(*) FROM review_decisions WHERE card IS NOT NULL"
        ).fetchone()[0]


def _hash(user):
    return hashlib.sha256(user.encode()).hexdigest()
