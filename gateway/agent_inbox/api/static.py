"""The static routes of the web mode (C0.7, CC-78; the web app's design, 5.6 rows 3 and 4, and 12.2): the web client's
bundle, served unsigned under the API's own origin, in `loopback` mode alone.

The routes are thirteen and each is explicit: the eight pages of the client (PAGES), which all serve `index.html`,
the three files at the bundle's root that a browser asks for by name (FILES), and one name's depth under `assets/`
and `icons/` (DIRS). There is no catch-all and no directory is served as one: a path that none of the thirteen takes
is a call of C3.1 and is refused unsigned as any is, 401 `signature_missing`. `api.app` lets a request pass unsigned
by the canonical path of the route that took it (CANONICAL, `api.app._static_call`), so no spelling of a path reaches
a file that its route's own pattern does not name.

What a bundle serves is decided by name first and then by the file: `index.html` and FILES' three at the root, and
each entry directly under `assets/` and `icons/` whose name is NAME whole and ends in an extension of TYPES. Such a
file is read only where its path, resolved, lies under the bundle's resolved root and is a regular file. Anything
else is not served and is no error: a link that leaves the root, a directory, a name out of form, a source map, a
dotfile.

In production the bundle is read once, whole, when the app is built, and served from memory; one that is not whole
stops the start (`BundleError`). In development each file is looked up as it is asked, so a build that is watched
shows at the next reload, and what is not there is `not_found`.
"""
import json
import os
import re
from pathlib import Path

from aiohttp import web

from agent_inbox.config import Config
from agent_inbox.context import Context
from agent_inbox.vocab import GatewayError

INDEX = "index.html"
BUILD = "build.json"
# The client's pages, each of which serves INDEX: the client's own router reads the path once the page has loaded.
PAGES = ("/", "/stream", "/item/{tag}", "/history", "/fleet", "/health", "/settings", "/pair")
# The files at the bundle's root that are asked for by name, each path with its file.
FILES = {"/sw.js": "sw.js", "/manifest.webmanifest": "manifest.webmanifest", "/build.json": BUILD}
# The bundle's two directories, each path with its directory: one name's depth, and no subdirectory.
DIRS = {"/assets/{file}": "assets", "/icons/{file}": "icons"}
# The thirteen routes by their canonical paths, as aiohttp names a route's resource: what passes unsigned.
CANONICAL: frozenset[str] = frozenset(PAGES) | frozenset(FILES) | frozenset(DIRS)
# A file's name, and a tag in a path (C7.1). Both are the routes' own patterns, so a path out of them is no static
# route at all.
NAME = r"[A-Za-z0-9][A-Za-z0-9._-]{0,127}"
TAG = r"[0-9a-f]{16}"
# The types, fixed by extension (the design's 12.2). A file of any other extension is not served. A font is WOFF2
# and no other kind: the one form the client's build emits its bundled face in.
TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
         ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json",
         ".png": "image/png", ".woff2": "font/woff2"}
# `Cache-Control`: a file of `assets/` carries its content's hash in its name and never changes under it; every other
# file is asked for again each time.
NO_CACHE = "no-cache"
IMMUTABLE = "public, max-age=31536000, immutable"

_ROOT_FILES = (INDEX, *FILES.values())  # the four that every whole bundle holds
_NAME = re.compile(NAME)
_BUNDLE_ID = re.compile(r"[0-9a-f]{64}")


class BundleError(RuntimeError):
    """A production bundle that is not whole, which stops the start. Its text names the file or the key of
    `build.json` that is at fault, and never a file's content."""


def _named(rel: str) -> bool:
    """Whether a bundle may serve the relative path `rel`, by its name alone: one of the four root files, or a name
    directly under `assets/` or `icons/` that is NAME whole and ends in an extension of TYPES."""
    if rel in _ROOT_FILES:
        return True
    directory, _, name = rel.partition("/")
    return (directory in DIRS.values() and _NAME.fullmatch(name) is not None
            and os.path.splitext(name)[1] in TYPES)


def _listable(path: str) -> bool:
    """Whether `path` may stand in `build.json`'s `files` (C0.7), by its form alone: a path that a browser asks for
    and a route serves a file of the bundle by, other than the page, the worker and `build.json` itself, which the
    client's stamp never lists. So `/manifest.webmanifest`, or `/assets/<name>` or `/icons/<name>` with a name that
    `_named` takes. `/index.html` is none: no route serves it, the page being served at `/`."""
    rel = path[1:]
    return path == "/manifest.webmanifest" or (path.startswith("/") and "/" in rel and _named(rel))


def _file(root: Path, rel: str) -> Path | None:
    """The file that the bundle under `root` serves at `rel`, as its resolved path: `rel` named as `_named` has it,
    each part of it spelt exactly as the listing of its directory spells an entry, the path resolved lying under the
    resolved root, and a regular file. None for anything else, a link that leaves the root, a directory and a file
    that is not there among them. The listing is asked because the file system may not tell: hera's matches a name
    without regard to case, so that a lookup by path alone would find `app.js` under `APP.js` too, in development,
    which looks each file up as it is asked, where production's table and a file system that tells the cases apart
    hold the one name."""
    if not _named(rel):
        return None
    try:
        base = root.resolve(strict=True)
        directory = base
        for part in rel.split("/"):
            if part not in os.listdir(directory):
                return None
            directory = directory / part
        path = (base / rel).resolve(strict=True)
    except OSError:  # not there, or a link that leads nowhere or in a circle
        return None
    return path if path.is_relative_to(base) and path.is_file() else None


def _read(root: Path, rel: str) -> bytes | None:
    """The bytes of the file that the bundle under `root` serves at `rel` (`_file`), None where it serves none or the
    file cannot be read."""
    path = _file(root, rel)
    if path is None:
        return None
    try:
        return path.read_bytes()
    except OSError:
        return None


def _table(root: Path) -> dict[str, bytes]:
    """Everything that the bundle under `root` serves, by relative path, read whole: the root files that are there,
    and each entry of `assets/` and `icons/` that `_read` serves. A directory that is not there holds nothing."""
    rels = list(_ROOT_FILES)
    for directory in DIRS.values():
        try:
            rels += [f"{directory}/{name}" for name in sorted(os.listdir(root / directory))]
        except OSError:
            pass
    table = {}
    for rel in rels:
        data = _read(root, rel)
        if data is not None:
            table[rel] = data
    return table


def _build(data: bytes) -> tuple[str, list[str]]:
    """`build.json`'s two values, its `bundle` and its `files`, from the file's bytes: a JSON object, in UTF-8, whose
    `bundle` is 64 lowercase hex characters and whose `files` is a list of texts that each begin with `/`. Anything
    else is a BundleError that names the key."""
    try:
        build = json.loads(data.decode("utf-8"))
    except (ValueError, RecursionError):  # UnicodeDecodeError and JSONDecodeError are ValueErrors
        raise BundleError("build.json is not JSON") from None
    if not isinstance(build, dict):
        raise BundleError("build.json is not a JSON object")
    bundle, files = build.get("bundle"), build.get("files")
    if not (isinstance(bundle, str) and _BUNDLE_ID.fullmatch(bundle)):
        raise BundleError("build.json: bundle is not 64 lowercase hex characters")
    if not (isinstance(files, list) and all(isinstance(path, str) and path.startswith("/") for path in files)):
        raise BundleError("build.json: files is not a list of paths that each begin with /")
    return bundle, files


def _bundle_of(data: bytes) -> str | None:
    """`build.json`'s `bundle` from the file's bytes, None where the file is out of its form (`_build`)."""
    try:
        return _build(data)[0]
    except BundleError:
        return None


def _stamp(root: Path) -> tuple[int, int] | None:
    """The size and the modification time, in nanoseconds, of the `build.json` that the bundle under `root` serves
    (`_file`), by which development tells that it has changed; None where it serves none."""
    path = _file(root, BUILD)
    try:
        status = None if path is None else path.stat()
    except OSError:
        return None
    return None if status is None else (status.st_size, status.st_mtime_ns)


class Bundle:
    """The web client's bundle as the gateway serves it (`load_bundle`). Production's holds its table, every file
    read once, and its id; development's holds neither and reads the directory at each call."""

    def __init__(self, root: Path, table: dict[str, bytes] | None = None, bundle_id: str | None = None) -> None:
        self._root, self._table, self._id = root, table, bundle_id
        self._stamp: tuple[int, int] | None = None  # development: build.json's `_stamp` when `_id` was last read

    def get(self, rel: str) -> bytes | None:
        """The file at the bundle's relative path `rel`, as `index.html` or `assets/<name>`: its bytes, or None where
        the bundle serves none there."""
        if self._table is not None:
            return self._table.get(rel)
        return _read(self._root, rel)

    def bundle_id(self) -> str | None:
        """`build.json`'s `bundle`, None where the file is not there or is out of its form (`_build`). Production's
        is the one read at the start. Development reads the file again whenever its size or its modification time has
        changed since the last read."""
        if self._table is not None:
            return self._id
        stamp = _stamp(self._root)
        if stamp is None or stamp != self._stamp:
            data = None if stamp is None else _read(self._root, BUILD)
            self._stamp = None if data is None else stamp  # a file that could not be read is read again
            self._id = None if data is None else _bundle_of(data)
        return self._id


def load_bundle(cfg: Config) -> Bundle:
    """The bundle under `cfg.web_root`, of a `loopback` configuration. In production it is read once, whole, into
    memory, and a BundleError names what is missing: a root that is no directory; one of the four root files that is
    not served; a `build.json` out of its form (`_build`); or a path of its `files`, named by its place in the list,
    that is `/index.html`, which no route serves, that is no path a listed file is served by (`_listable`), or that
    names no file of the table, its leading `/` dropped. So a bundle whose `files` the gateway could not serve, path
    for path, to the service worker that fetches them does not start. In development nothing is read here: the
    bundle looks each file up as it is asked."""
    root = cfg.web_root
    if cfg.env != "prod":
        return Bundle(root)
    if not root.is_dir():
        raise BundleError("web_root is not a directory")
    table = _table(root)
    for rel in _ROOT_FILES:
        if rel not in table:
            raise BundleError(f"{rel} is not a file of the bundle")
    bundle, files = _build(table[BUILD])
    for place, path in enumerate(files):
        if path == "/" + INDEX:
            raise BundleError(f"build.json: files[{place}] is /{INDEX}, which no route serves: the page is served at /")
        if not _listable(path):
            raise BundleError(f"build.json: files[{place}] is not /assets/<name>, /icons/<name> or "
                              "/manifest.webmanifest")
        if path[1:] not in table:
            raise BundleError(f"build.json: files[{place}] names no file of the bundle")
    return Bundle(root, table, bundle)


def _pattern(canonical: str) -> str:
    """A static route's path as aiohttp takes it: its canonical path with each name held to its form, a tag to TAG
    and a file's name to NAME."""
    return canonical.replace("{tag}", "{tag:" + TAG + "}").replace("{file}", "{file:" + NAME + "}")


def _response(bundle: Bundle, rel: str) -> web.Response:
    """The bundle's file at `rel` with its type, by its extension, and its `Cache-Control`, IMMUTABLE for a file of
    `assets/` and NO_CACHE for every other. A file the bundle does not serve is `not_found`."""
    data = bundle.get(rel)
    if data is None:
        raise GatewayError("not_found")
    cache = IMMUTABLE if rel.startswith("assets/") else NO_CACHE
    return web.Response(body=data, headers={"Content-Type": TYPES[os.path.splitext(rel)[1]], "Cache-Control": cache})


def routes(ctx: Context, bundle: Bundle) -> list[web.RouteDef]:
    """The thirteen static routes over `bundle`, each to GET alone, with no HEAD beside it: PAGES, each serving INDEX;
    FILES, each its own file; DIRS, each the file named under its directory. `ctx` is taken as every group of calls
    takes it; the bundle is the one that `api.app.build_app` gave it."""
    def the_file(rel: str):
        async def handler(request: web.Request) -> web.Response:
            """The one file `rel`, whatever the request's path or query."""
            return _response(bundle, rel)
        return handler

    def a_file_of(directory: str):
        async def handler(request: web.Request) -> web.Response:
            """The file of `directory` that the path names, its name already NAME whole by the route's pattern."""
            return _response(bundle, f"{directory}/{request.match_info['file']}")
        return handler

    return ([web.get(_pattern(path), the_file(INDEX), allow_head=False) for path in PAGES]
            + [web.get(path, the_file(rel), allow_head=False) for path, rel in FILES.items()]
            + [web.get(_pattern(path), a_file_of(directory), allow_head=False) for path, directory in DIRS.items()])
