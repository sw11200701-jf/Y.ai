"""Credential receipts contain metadata only; retired references are durable until cleaned."""
import hashlib
import json
from sqlalchemy import select, func
from app.db import Resource, utc_now
from app.rbac import audit
from pydantic import Field
from .schemas import ProviderView as BaseProviderView, Strict


class ProviderView(BaseProviderView):
    credential: dict = Field(default_factory=dict)


class ProviderList(Strict):
    items: list[ProviderView]


def discard_uncommitted(session, ref):
    """Never delete a reference if a commit may already have made it live."""
    if not ref:
        return
    try:
        session.rollback()
        if session.scalar(select(Resource.id).where(func.json_extract(Resource.payload, '$.secret_ref') == ref).limit(1)) is None:
            from app.secrets import delete_secret
            delete_secret(ref)
    except Exception:
        import logging
        logging.getLogger(__name__).error('MODEL_CREDENTIAL_ROLLBACK_CLEANUP_PENDING')


def metadata(raw, ref, old):
    previous = old.get('credential', {})
    return {'version': previous.get('version', 0) + 1,
            'identifier': hashlib.sha256(ref.encode()).hexdigest()[:12] if ref else None,
            'hint': ('••••' + raw[-4:]) if len(raw) >= 8 else ('••••' if raw else None),
            'changed_at': utc_now(), 'verification': 'not_checked'}


def view(value, owner):
    saved = value.get('credential', {})
    has_key = bool(value.get('secret_ref'))
    return {'version': saved.get('version', 0),
            'identifier': saved.get('identifier') if owner else None,
            'hint': saved.get('hint') if owner else None,
            'changed_at': saved.get('changed_at'),
            'last_operation': saved.get('last_operation'),
            'state': 'configured' if has_key else 'empty',
            'legacy': has_key and not bool(saved),
            'cleanup_status': 'pending' if value.get('retired_secret_refs') else saved.get('cleanup_status', 'not_required'),
            'verification': saved.get('verification', 'not_checked')}


def clean_retired(session, context, identifier):
    from app.platform_api import write_lock
    from .service import managed_row, PROVIDER, provider_view
    from app.secrets import delete_secret, read_secret
    write_lock(session)
    row, current = managed_row(session, context, PROVIDER, identifier, write=True)
    pending = current.get('retired_secret_refs', [])
    remaining = []
    for ref in pending:
        used = session.scalar(select(Resource.id).where(
            func.json_extract(Resource.payload, '$.secret_ref') == ref).limit(1))
        if used is not None:
            remaining.append(ref)
            continue
        try:
            delete_secret(ref)
            if read_secret(ref) is not None:
                remaining.append(ref)
        except Exception:
            remaining.append(ref)
    if pending:
        current['retired_secret_refs'] = remaining
        current['credential'] = {**current.get('credential', {}),
            'cleanup_status': 'pending' if remaining else 'removed', 'cleanup_checked_at': utc_now()}
        row.payload = json.dumps(current, ensure_ascii=False)
        audit(session, context, 'model_credential_cleanup', PROVIDER, identifier,
              {'status': 'pending' if remaining else 'removed', 'remaining': len(remaining)})
        if remaining:
            import logging
            logging.getLogger(__name__).warning('MODEL_CREDENTIAL_CLEANUP_PENDING provider=%s count=%d', identifier, len(remaining))
    session.commit()
    return provider_view(current)
