"""Loads lesson content from content/*.json once at startup and serves it from memory."""
import json
from pathlib import Path


class ContentStore:
    def __init__(self, content_dir: Path):
        self.content_dir = Path(content_dir)
        self.modules: list[dict] = []
        self.lessons: dict[str, dict] = {}
        self.lesson_module: dict[str, dict] = {}
        self.order: list[str] = []
        self.reload()

    def reload(self) -> None:
        files = sorted(self.content_dir.glob('*.json'))
        if not files:
            raise RuntimeError(f'No content JSON files found in {self.content_dir}')
        modules = [json.loads(f.read_text(encoding='utf-8')) for f in files]
        modules.sort(key=lambda m: m['num'])
        self.modules = modules
        self.lessons, self.lesson_module, self.order = {}, {}, []
        for m in modules:
            for lesson in m['lessons']:
                self.lessons[lesson['id']] = lesson
                self.lesson_module[lesson['id']] = m
                self.order.append(lesson['id'])

    @staticmethod
    def module_meta(m: dict) -> dict:
        return {k: m.get(k) for k in ('id', 'num', 'title', 'short', 'tagline', 'hue', 'widgetFile')}

    def catalog(self) -> list[dict]:
        """Light-weight course map for the sidebar, home page and client-side search."""
        out = []
        for m in self.modules:
            meta = self.module_meta(m)
            meta['lessons'] = [
                {
                    'id': l['id'],
                    'title': l['title'],
                    'summary': l.get('summary', ''),
                    'duration': l.get('duration', ''),
                    'hasWidget': bool(l.get('widget')),
                    'concepts': [{'name': c['name'], 'keywords': c.get('keywords', [])} for c in l.get('concepts', [])],
                }
                for l in m['lessons']
            ]
            out.append(meta)
        return out

    def lesson(self, lesson_id: str) -> dict | None:
        lesson = self.lessons.get(lesson_id)
        if lesson is None:
            return None
        i = self.order.index(lesson_id)
        return {
            **lesson,
            'module': self.module_meta(self.lesson_module[lesson_id]),
            'index': i,
            'indexInModule': self.lesson_module[lesson_id]['lessons'].index(lesson),
            'prev': self._nav(i - 1),
            'next': self._nav(i + 1),
        }

    def _nav(self, i: int) -> dict | None:
        if 0 <= i < len(self.order):
            lid = self.order[i]
            return {'id': lid, 'title': self.lessons[lid]['title']}
        return None
