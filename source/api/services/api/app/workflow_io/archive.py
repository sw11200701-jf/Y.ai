"""Read one bounded workflow member in memory. Companion files stay untouched."""
from io import BytesIO
from pathlib import PurePosixPath
from zipfile import BadZipFile, ZipFile
from zlib import error as ZipCompressionError

from .parsing import FileError, MAX_BYTES


def select_workflow(content, filename, selected=None):
    if not content.startswith(b'PK\x03\x04') and not filename.lower().endswith('.zip'):
        if selected:
            raise FileError('ARCHIVE_ENTRY_INVALID', '单文件导入无需选择压缩包成员')
        return content, filename, []
    try:
        with ZipFile(BytesIO(content)) as archive:
            entries = archive.infolist()
            if len(entries) > 128:
                raise FileError('FILE_LIMIT', '压缩包文件数量超过 128')
            candidates = {}
            for item in entries:
                name = item.filename
                path = PurePosixPath(name)
                if (item.is_dir() or path.is_absolute() or '..' in path.parts or '\\' in name
                        or ':' in name or any(ord(ch) < 32 for ch in name)
                        or len(name) > 400 or path.parts[0] == '__MACOSX'
                        or path.suffix.lower() not in {'.yaml', '.yml', '.dsl', '.json'}):
                    continue
                if name in candidates:
                    raise FileError('ARCHIVE_ENTRY_INVALID', '压缩包内有重复的工作流文件路径')
                candidates[name] = item
            if not candidates:
                raise FileError('ARCHIVE_NO_WORKFLOW', '压缩包中没有 YAML、DSL 或 JSON 工作流定义')
            if selected is None and len(candidates) > 1:
                return None, filename, sorted(candidates)
            selected = selected or next(iter(candidates))
            item = candidates.get(selected)
            if item is None:
                raise FileError('ARCHIVE_ENTRY_INVALID', '所选工作流文件不在此压缩包中')
            if item.file_size > MAX_BYTES or item.flag_bits & 1:
                raise FileError('FILE_LIMIT', '所选工作流文件超过 2MiB 或已加密')
            with archive.open(item) as stream:
                data = stream.read(MAX_BYTES + 1)
            if len(data) > MAX_BYTES:
                raise FileError('FILE_LIMIT', '解压后的工作流文件超过 2MiB')
            return data, selected, sorted(candidates)
    except (BadZipFile, NotImplementedError, RuntimeError, OSError, ValueError, ZipCompressionError) as exc:
        if isinstance(exc, FileError):
            raise
        raise FileError('ARCHIVE_INVALID', 'ZIP 无法读取，请检查压缩包是否完整') from None
