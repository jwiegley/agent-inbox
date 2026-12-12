"""The static routes of the web mode (C0.7, CC-78): thirteen, each explicit, served unsigned to GET alone from the web
client's bundle, in `loopback` mode only; and the bundle, read once and whole in production, looked up in
development."""
import dataclasses
import json
import os

import pytest
from yarl import URL

from agent_inbox.api import static
from agent_inbox.api.app import build_app
from tests.helpers import ASSET, BUNDLE_ID, as_loopback, client_for, make_ctx, run

PAGES = ["/", "/stream", "/item/0123456789abcdef", "/history", "/fleet", "/health", "/settings", "/pair", "/pair?x=1"]
FILES = [("/assets/" + ASSET, "assets/" + ASSET, "text/javascript; charset=utf-8", static.IMMUTABLE),
         ("/sw.js", "sw.js", "text/javascript; charset=utf-8", "no-cache"),
         ("/manifest.webmanifest", "manifest.webmanifest", "application/manifest+json", "no-cache"),
         ("/build.json", "build.json", "application/json", "no-cache"),
         ("/icons/icon-192.png", "icons/icon-192.png", "image/png", "no-cache")]
# What must never be served. Dots are sent percent-encoded: a client's URL library folds a literal `..` away before
# it is sent, and the router matches the decoded path, so both spellings are one path to it.
OUTSIDE = ["/assets/%2e%2e%2Fbuild.json", "/assets/%2e%2e/build.json", "/assets/%2e%2e", "/assets/.hidden.js",
           "/assets/app.js.map", "/assets/secret.txt", "/assets/link.js", "/assets/sub/app.js", "/assets/", "/assets",
           "/icons/%2e%2e%2F%2e%2e%2Fgateway.toml", "/index.html", "/gateway.toml", "/inbox.sqlite3", "/tag.key",
           "/item/not-a-tag", "/item/0123456789ABCDEF", "/item/0123456789abcdef/x", "/stream/", "/pair/x", "/v1",
           "/sw.js/", "/" + "a" * 200]


def served(tmp_path, env="prod"):
    return as_loopback(make_ctx(tmp_path, env))


def test_each_static_route_serves_its_file_unsigned_with_its_type(tmp_path):
    ctx = served(tmp_path)
    root = ctx.cfg.web_root
    async def go():
        async with client_for(build_app(ctx)) as c:
            for path in PAGES:
                r = await c.get(path)
                assert (r.status, r.headers["Content-Type"], r.headers["Cache-Control"], await r.read()) == (
                    200, "text/html; charset=utf-8", "no-cache", (root / "index.html").read_bytes()), path
            for path, rel, kind, cache in FILES:
                r = await c.get(path)
                assert (r.status, r.headers["Content-Type"], r.headers["Cache-Control"], await r.read()) == (
                    200, kind, cache, (root / rel).read_bytes()), path
    run(go())
    assert ctx.bundle.bundle_id() == BUNDLE_ID


def test_the_static_routes_are_exactly_the_listed_ones_and_none_is_a_catch_all(tmp_path):     # Review Focus 1
    listed = {"/", "/stream", "/item/{tag}", "/history", "/fleet", "/health", "/settings", "/pair", "/assets/{file}",
              "/sw.js", "/manifest.webmanifest", "/build.json", "/icons/{file}"}
    assert static.CANONICAL == listed
    routes = list(build_app(served(tmp_path / "web")).router.routes())
    unsigned = [route for route in routes if route.resource.canonical in static.CANONICAL]
    assert {route.resource.canonical for route in unsigned} == listed and len(unsigned) == 13
    assert all(route.method == "GET" for route in unsigned)
    assert all(canonical.startswith("/v1/") for canonical in {r.resource.canonical for r in routes} - listed)
    native = build_app(make_ctx(tmp_path / "native", listen="addresses")).router.routes()
    assert not {route.resource.canonical for route in native} & listed                         # none in addresses mode


@pytest.mark.parametrize("env", ["prod", "dev"])
def test_nothing_outside_the_bundles_listed_files_is_ever_served(tmp_path, env):               # Review Focus 1
    ctx = served(tmp_path, env)
    assets = ctx.cfg.web_root / "assets"
    (tmp_path / "secret.js").write_text("export const secret = 1;\n")       # beside the bundle, not in it
    (assets / "link.js").symlink_to(tmp_path / "secret.js")                 # a link that leaves the bundle
    for name in (".hidden.js", "app.js.map", "secret.txt"):
        (assets / name).write_text("x")
    (assets / "sub").mkdir()
    (assets / "sub" / "app.js").write_text("x")
    async def go():
        async with client_for(build_app(ctx)) as c:
            for path in OUTSIDE:
                r = await c.get(URL(path, encoded=True))
                assert r.status in (401, 404), path
                assert (await r.json())["error"]["code"] in ("signature_missing", "not_found"), path
            for method in ("POST", "PUT", "DELETE", "HEAD"):                # a static route takes GET alone
                assert (await c.request(method, "/pair")).status == 401, method
    run(go())


FONT = "inbox-sans-0a1b2c3d.woff2"
NO_FONTS = ["inbox-sans-0a1b2c3d.woff", "inbox-sans-0a1b2c3d.ttf", "inbox-sans-0a1b2c3d.otf", "inbox-sans-0a1b2c3d.eot"]


def with_fonts(root, listed):
    """Write a font of each kind under the bundle's `assets/`, and list `listed` of them in `build.json`."""
    for name in (FONT, *NO_FONTS):
        (root / "assets" / name).write_bytes(b"wOF2, and no more of a font")
    build = json.loads((root / "build.json").read_text())
    build["files"] += ["/assets/" + name for name in listed]
    (root / "build.json").write_text(json.dumps(build))


@pytest.mark.parametrize("env", ["prod", "dev"])
def test_the_bundles_font_is_served_as_woff2_and_no_other_kind_of_font_is(tmp_path, env):
    ctx = served(tmp_path, env)
    with_fonts(ctx.cfg.web_root, [FONT])
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await c.get("/assets/" + FONT)
            assert (r.status, r.headers["Content-Type"], r.headers["Cache-Control"], await r.read()) == (
                200, "font/woff2", static.IMMUTABLE, b"wOF2, and no more of a font")
            for name in NO_FONTS:
                r = await c.get("/assets/" + name)
                assert (r.status, (await r.json())["error"]["code"]) == (404, "not_found"), name
    run(go())


@pytest.mark.parametrize("name", NO_FONTS)
def test_a_build_json_that_lists_a_font_of_another_kind_stops_production(tmp_path, name):
    ctx = served(tmp_path)
    with_fonts(ctx.cfg.web_root, [FONT, name])
    with pytest.raises(static.BundleError, match=r"files\[4\] is not /assets/<name>"):
        build_app(ctx)


@pytest.mark.parametrize("gone", ["index.html", "build.json", "sw.js", "manifest.webmanifest", "assets/" + ASSET,
                                  "icons/icon-192.png"])
def test_production_refuses_a_bundle_that_is_not_whole_and_development_serves_what_is_there(tmp_path, gone):
    prod = served(tmp_path / "prod")
    (prod.cfg.web_root / gone).unlink()
    with pytest.raises(static.BundleError):
        build_app(prod)
    dev = served(tmp_path / "dev", "dev")
    (dev.cfg.web_root / gone).unlink()
    async def go():
        async with client_for(build_app(dev)) as c:
            r = await c.get("/" if gone == "index.html" else "/" + gone)
            assert (r.status, (await r.json())["error"]["code"]) == (404, "not_found")
            assert (await c.get("/pair")).status == (404 if gone == "index.html" else 200)
    run(go())


@pytest.mark.parametrize("text", ["{", "[]", '{"bundle": "AB", "files": []}', '{"bundle": "' + BUNDLE_ID + '"}',
                                  '{"bundle": "' + BUNDLE_ID + '", "files": ["assets/' + ASSET + '"]}',
                                  '{"bundle": "' + BUNDLE_ID + '", "files": ["/assets/none.js"]}'])
def test_a_build_json_out_of_its_form_stops_production(tmp_path, text):
    ctx = served(tmp_path)
    (ctx.cfg.web_root / "build.json").write_text(text)
    with pytest.raises(static.BundleError):
        build_app(ctx)


def test_production_serves_from_memory_and_development_looks_each_file_up(tmp_path):
    prod, dev = served(tmp_path / "prod"), served(tmp_path / "dev", "dev")
    async def late(ctx):
        async with client_for(build_app(ctx)) as c:
            (ctx.cfg.web_root / "assets" / "late-1.js").write_text("export {};\n")     # written after the start
            (ctx.cfg.web_root / "build.json").write_text(json.dumps({"bundle": "cd" * 32, "files": []}))
            return (await c.get("/assets/late-1.js")).status, ctx.bundle.bundle_id()
    assert run(late(prod)) == (404, BUNDLE_ID)
    assert run(late(dev)) == (200, "cd" * 32)
    (dev.cfg.web_root / "build.json").write_text("{")
    assert dev.bundle.bundle_id() is None


# Beyond the brief: the error's text, which names the file or the key and nothing a file holds; a bundle reached
# through a link, as a built one is; and a directory under a file's name.

NOT_LISTABLE = "build.json: files[{}] is not /assets/<name>, /icons/<name> or /manifest.webmanifest"


@pytest.mark.parametrize("text,said", [
    ("{", "build.json is not JSON"),
    ("[]", "build.json is not a JSON object"),
    ('{"bundle": "AB", "files": []}', "build.json: bundle is not 64 lowercase hex characters"),
    ('{"bundle": "' + BUNDLE_ID + '", "files": ["assets/' + ASSET + '"]}',
     "build.json: files is not a list of paths that each begin with /"),
    ('{"bundle": "' + BUNDLE_ID + '", "files": ["/manifest.webmanifest", "/assets/none.js"]}',
     "build.json: files[1] names no file of the bundle"),
    # The whole-branch review: a path of `files` is one that a route serves a listed file by, and the three root
    # files that the table also holds are none: the page is served at `/`, never at `/index.html`.
    ('{"bundle": "' + BUNDLE_ID + '", "files": ["/index.html", "/sw.js", "/build.json", "/assets/' + ASSET + '"]}',
     "build.json: files[0] is /index.html, which no route serves: the page is served at /"),
    ('{"bundle": "' + BUNDLE_ID + '", "files": ["/assets/' + ASSET + '", "/index.html"]}',
     "build.json: files[1] is /index.html, which no route serves: the page is served at /"),
    ('{"bundle": "' + BUNDLE_ID + '", "files": ["/assets/' + ASSET + '", "/sw.js"]}', NOT_LISTABLE.format(1)),
    ('{"bundle": "' + BUNDLE_ID + '", "files": ["/build.json"]}', NOT_LISTABLE.format(0)),
    ('{"bundle": "' + BUNDLE_ID + '", "files": ["/icons/icon-192.png", "/manifest.webmanifest", "/"]}',
     NOT_LISTABLE.format(2)),
    ('{"bundle": "' + BUNDLE_ID + '", "files": ["/pair"]}', NOT_LISTABLE.format(0)),
    ('{"bundle": "' + BUNDLE_ID + '", "files": ["/assets/../build.json"]}', NOT_LISTABLE.format(0)),
    ('{"bundle": "' + BUNDLE_ID + '", "files": ["/assets/sub/app.js"]}', NOT_LISTABLE.format(0)),
    ('{"bundle": "' + BUNDLE_ID + '", "files": ["/assets/app.js.map"]}', NOT_LISTABLE.format(0)),
    ('{"bundle": "' + BUNDLE_ID + '", "files": ["/sub/' + ASSET + '"]}', NOT_LISTABLE.format(0))])
def test_a_bundle_errors_text_names_the_key_and_nothing_the_file_holds(tmp_path, text, said):
    ctx = served(tmp_path)
    (ctx.cfg.web_root / "build.json").write_text(text)
    with pytest.raises(static.BundleError) as refused:
        static.load_bundle(ctx.cfg)
    assert str(refused.value) == said and refused.value.__cause__ is None
    # no fault of the JSON reader's, which holds the document, is shown beneath it
    assert refused.value.__context__ is None or refused.value.__suppress_context__


def test_a_bundle_error_names_the_file_that_is_missing_or_the_root(tmp_path):
    ctx = served(tmp_path)
    (ctx.cfg.web_root / "sw.js").unlink()
    with pytest.raises(static.BundleError, match=r"^sw\.js is not a file of the bundle$"):
        static.load_bundle(ctx.cfg)
    (ctx.cfg.web_root / "sw.js").mkdir()                                    # a directory is no file of it either
    with pytest.raises(static.BundleError, match=r"^sw\.js is not a file of the bundle$"):
        static.load_bundle(ctx.cfg)
    ctx.cfg = dataclasses.replace(ctx.cfg, web_root=tmp_path / "none")
    with pytest.raises(static.BundleError, match="^web_root is not a directory$"):
        static.load_bundle(ctx.cfg)


@pytest.mark.parametrize("env", ["prod", "dev"])
def test_a_bundle_reached_through_a_link_is_served_and_a_directory_under_a_files_name_is_not(tmp_path, env):
    ctx = served(tmp_path, env)
    built = ctx.cfg.web_root
    (built / "assets" / "dir.js").mkdir()
    (tmp_path / "result").symlink_to(built, target_is_directory=True)       # as a built bundle is linked to
    ctx.cfg = dataclasses.replace(ctx.cfg, web_root=tmp_path / "result")
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await c.get("/assets/" + ASSET)
            assert (r.status, await r.read()) == (200, (built / "assets" / ASSET).read_bytes())
            assert (await c.get("/")).status == 200
            r = await c.get("/assets/dir.js")
            assert (r.status, (await r.json())["error"]["code"]) == (404, "not_found")
    run(go())
    assert ctx.bundle.bundle_id() == BUNDLE_ID


def test_a_build_json_that_lists_every_file_the_routes_serve_by_a_listed_path_starts_production(tmp_path):
    ctx = served(tmp_path)
    listed = ["/assets/" + ASSET, "/icons/icon-192.png", "/manifest.webmanifest"]      # as the client's stamp writes it
    (ctx.cfg.web_root / "build.json").write_text(json.dumps({"bundle": BUNDLE_ID, "files": listed}))
    assert static.load_bundle(ctx.cfg).bundle_id() == BUNDLE_ID
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert [(await c.get(path)).status for path in listed] == [200, 200, 200]
    run(go())


# The whole-branch review: on a file system that matches names without regard to case, as hera's, a lookup by path
# finds `app.js` under `APP.JS`. A file is served by its exact name alone, as the directory's own listing spells it,
# so that development answers as production does and as a file system that tells the cases apart.

@pytest.mark.parametrize("env", ["prod", "dev"])
def test_a_file_is_served_under_its_exact_name_alone_whatever_the_file_system_makes_of_case(tmp_path, env):
    ctx = served(tmp_path, env)
    root = ctx.cfg.web_root
    async def go():
        async with client_for(build_app(ctx)) as c:
            for path in ("/assets/APP-0A1B2C3D.js", "/assets/App-0a1b2c3d.js", "/icons/ICON-192.png"):
                r = await c.get(path)
                assert (r.status, (await r.json())["error"]["code"]) == (404, "not_found"), path
            for path in ("/assets/" + ASSET, "/icons/icon-192.png", "/sw.js", "/"):
                assert (await c.get(path)).status == 200, path
    run(go())
    # and the fixed names: a bundle that spells one of them in another case does not hold that file
    (root / "sw.js").rename(root / "SW.js")
    (root / "assets").rename(root / "Assets")
    assert {"SW.js", "Assets"} <= set(os.listdir(root)) and not {"sw.js", "assets"} & set(os.listdir(root))
    assert static._file(root, "sw.js") is None and static._file(root, "assets/" + ASSET) is None
    assert static._file(root, "index.html") == (root / "index.html").resolve()
    if env == "prod":
        with pytest.raises(static.BundleError, match=r"^sw\.js is not a file of the bundle$"):
            static.load_bundle(ctx.cfg)
