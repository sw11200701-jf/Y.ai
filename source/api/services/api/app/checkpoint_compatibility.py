"""Exact source pairs verified to share the durable checkpoint format."""

COMPATIBLE_SOURCE_PAIRS = frozenset({
    # Ordinary build before and after approval-clock accounting. Keep the
    # stored engine identity and checkpoint thread ID for the old run.
    (
        "233295b1ba03447e01bd356e8647b68a6bf38346e863cd6831fccec4633cf3dd",
        "5d8843ed87021c3b3b90d22e7c921dfa793bb2093e76931498f65ca57cc49d66",
    ),
    # The integrated event build passed the same historical-resume rehearsal.
    (
        "233295b1ba03447e01bd356e8647b68a6bf38346e863cd6831fccec4633cf3dd",
        "b1c2c0fda61bf4d31bf0fbacf06032366fa3ffbce813aef9bc676a8f38a5e8a5",
    ),
})


def matches_engine(saved, current):
    if saved == current:
        return True
    if not isinstance(saved, dict):
        return False
    saved_source = saved.get("compiler_sha256")
    if not isinstance(saved_source, str):
        return False
    source_pair = (saved_source, current["compiler_sha256"])
    return source_pair in COMPATIBLE_SOURCE_PAIRS and {
        **saved, "compiler_sha256": current["compiler_sha256"],
    } == current
