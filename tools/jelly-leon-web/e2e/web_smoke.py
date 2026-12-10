#!/usr/bin/env python3
"""Web-client-smoketest voor jelly-leon-web (B03-001/B03-014 webdeel; simulator, géén echte apparaten).

Start de officiële Jellyfin-serverimage (vast op digest) en stuurt een echte Chromium-browser (Playwright) door de
gebruikersreizen van een stock-client:

  --modus fork   onze productiebuild (dist/) alleen-lezen gemount op /jellyfin/jellyfin-web
  --modus stock  de web-client die in de officiële image zit (referentie: "geen regressie" = zelfde uitkomst)

Stappen (elk met eigen resultaat in het rapport):
  API     gezond → technische identiteit ("Jellyfin Server", upstream-versie) → juiste webbron geserveerd →
          zichtbare naam (fork "Jelly Leon", stock "Jellyfin"; de enige merkwijziging, ADR-0003/JLW-0002) →
          eerste-startwizard → bibliotheek met zelfgegenereerde WAV → kinderprofiel zonder bibliotheektoegang →
          zoekresultaten per gebruiker (server-ACL) → zonder token geweigerd → (12.x) legacy-authenticatie uit
          (X-Emby-Token, api_key= en X-Emby-Authorization geweigerd; BG-01)
  Browser (nl-NL), per layout (12.x: Modern = standaard, Legacy = "desktop-legacy" via de upstream-instelling `layout`):
          Nederlandse aanmeldpagina → fout wachtwoord geweigerd (negatieve test) → inloggen → startscherm met
          bibliotheek → juiste layout actief → technische identiteit van de webclient ongewijzigd ("Jellyfin Web" +
          upstream-versie in /Sessions, localStorage-sleutel jellyfin_credentials) → zoeken → detailpagina → afspelen
          (stream 200/206) → kinderprofiel vindt de titel niet → 360/390/768/1440 px zonder horizontale overloop
          Met --anime: de sectie Anime van het startscherm (JLW-0004, B03-002): afwezig bij een stock-server (route 404),
          bij --anime mock beantwoordt de browser de sectieroute (alleen lokaal) en staat er één kaart met de ID's als tekst
          Met --kwaliteit: het kwaliteitslabel op de detailpagina (JLW-0007, B03-057 W4): afwezig bij een stock-server
          (Q2 404) zonder consolefout; bij --kwaliteit mock beantwoordt de browser Q2 (alleen lokaal): label bij een
          bevinding, geen label bij 404 (onzichtbaar item, EX36), 403, 500, een ongeldig antwoord en label uit
          Met --apparaatprofiel: rolbepaling, probe E2 en profieladvies E1 (JLW-0008, B03-065): bij afwezig (stock/uit)
          geen E2-probe en ongewijzigd upstreamprofiel; bij mock (alleen lokaal) beperkende regel actief, onbevestigde
          verruiming genegeerd, probe ≤ 64 KiB, terugval bij status 501 en officiële app zonder opt-in ongemoeid
          Met --afspelen: de afspeelplugin `jellyLeon/playback` (S-G4-22, terugval_proef.py) met een zelfgemaakte
          testfilm: bij afwezig (stock of plugin niet in config.json) geen verzoek naar E3/E4/E5; bij mock (alleen
          lokaal) hangt Direct Play, valt de speler terug naar omzetten en wordt de hele terugval gemeten (JLT-41, n en
          p95 ≤ 12 s), met melding, OSD-label, Playback Info, E4 zonder titel, pauzeren/spoelen en module uit
          Met --dit-apparaat: het scherm "Dit apparaat" (JLW-0010, B03-066 W4/W5): bij afwezig (stock/module uit)
          geen menupunt op de upstream-pagina Afspelen en geen schrijfverzoek; bij mock (alleen lokaal) beantwoordt de
          browser E6/E7/E8/E8b: menupunt, rol en regels, proef zonder geschikte titel, afwijzen (E7 met If-Match en
          Idempotency-Key), vergeten na bevestiging (E8), kinderprofiel zonder knoppen en geen eigen browseropslag
          Met --scenes: de scènezoeker (JLW-0010, B03-008): bij afwezig (stock/module uit) geen menupunt op de
          upstream-zoekpagina en geen eigen element erin; bij mock (alleen lokaal) beantwoordt de browser
          GET /media/v1/search: menupunt, zoekterm → titel, tijdcode en cue, "Afspelen vanaf hier" start met de tijdcode
          in ticks, leeg, fout en een kinderprofiel dat alleen "Geen treffer" ziet; een netwerkfout laat de upstream-zoekpagina werken
          Met --ondertitels: "Ondertitels (Jelly Leon)" en de correctie-editor (S-P5-120/121, B03-048/B03-049 webdeel;
          ondertitels_proef.py): bij afwezig (stock/module uit) geen ingang en geen consolefout; bij mock (alleen lokaal)
          beantwoordt de browser de routes van module Subtitles: rechten, 404, 501, XSS, taak stoppen bij sluiten,
          editor met 412, >42 tekens, woordenlijst na bevestiging, alleen-toetsenbord, geforceerde fouten, 360-1440 px
  Opslag  (alleen als dit script de server zelf start; uit te zetten met --zonder-herstart)
          herstart van de container → zelfde server-ID, beheerder logt in, testnummer met hetzelfde ID, stream 200,
          kinderprofiel ziet nog steeds niets; in modus fork daarna "terugzetten": dezelfde /config met de
          stock-webclient van de image (vorige binary, B03-013) en weer "vooruit" naar de fork-build — telkens
          dezelfde controles. Zo blijft na herstart en terugzetten alles werken zonder dataverlies.

Wachtwoorden worden per run willekeurig gemaakt en nooit in het rapport gezet; tokens worden geredigeerd.
Dit bewijst alleen protocol- en UI-gedrag in een browser — echte tv's/telefoons blijven NIET GEVALIDEERD (D15).
Exitcodes: 0 = alle stappen geslaagd, 1 = minstens één stap mislukt, 3 = omgevingsfout (docker/playwright/dist).
Een omgevingsfout geeft nooit een rapport met resultaat "geslaagd": de ontbrekende stap staat er als mislukt in.
"""

from __future__ import annotations

import argparse
import dataclasses
import hashlib
import json
import os
import re
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import make_test_media  # noqa: E402

REPO_ROOT = Path(__file__).resolve().parents[3]
DEFAULT_IMAGE = (
    "docker.io/jellyfin/jellyfin:12.4@sha256:fea863d0cd9ec445985d9c75fc6ed64e38a1d2766cf0c250a33d553f4fc1b771"
)
# Zichtbare naam per webclient: de fork-build heet "Jelly Leon" (JLW-0002, de enige merkwijziging; ADR-0003),
# de stock-webclient uit de officiële image "Jellyfin". De technische identiteit blijft in beide "Jellyfin".
VISIBLE_NAME = {"fork": "Jelly Leon", "stock": "Jellyfin"}
WEB_CLIENT_NAME = "Jellyfin Web"
# Layouts van jellyfin-web 12.x (src/constants/layoutMode.ts): zonder instelling kiest apphost.getDefaultLayout()
# Modern; "desktop-legacy" kiest de Legacy-app. De instelling staat upstream in localStorage onder `layout`.
LAYOUTS = {"modern": None, "legacy": "desktop-legacy"}
WEB_DIR_IN_IMAGE = "/jellyfin/jellyfin-web"
LIBRARY_PATH = "/media/muziek"
FILMS_PATH = "/media/films"
TRACK_NAME = "Sinus 440 Hz"
VIEWPORTS = ((360, 780), (390, 844), (768, 1024), (1440, 900))
CLIENT = {"Client": "Jelly Leon Web Smoketest", "Device": "CI", "DeviceId": "jlw-web-smoke", "Version": "0.1.0"}
# Startschermrij "Aanbevolen voor jou" (JLW-0004, B03-036): eigen sectie naast de tien upstream-secties.
REC_ROW = ".jlRecommendations"
REC_TITLE = "Aanbevolen voor jou"
HOME_SECTIONS = 10
# Dialogen W-2 tot en met W-4 (S-G4-45): openen en sluiten schrijft niets, zeker geen kijkgegevens.
REC_DIALOG_WAIT_MS = 15000
REC_API = "/media/v1/recommendations/"
HISTORY_WRITE = re.compile(
    r"/(UserPlayedItems|PlayingItems|Sessions/Playing|UserFavoriteItems|PlayedItems|FavoriteItems)\b"
    r"|/UserItems/[^/?]+/(UserData|Rating)|/Items/[^/?]+/Rating", re.IGNORECASE)
# Ruim boven de time-out van 3 s van de rij: daarna staat de eindtoestand van de rij vast.
REC_SETTLE_MS = 5000
# Startschermsectie "Anime" (JLW-0004, B03-002): eigen sectie naast de tien upstream-secties, bron
# GET /media/v1/metadata/sections/anime. Een stock-server geeft 404: dan staat er geen sectie.
ANIME_ROW = ".jlAnime"
ANIME_TITLE = "Anime"
ANIME_GLOB = "**/media/v1/metadata/sections/anime*"
# Gegevens van een externe bron zijn tekst: deze waarde mag nooit als HTML in de DOM komen.
ANIME_XSS = "<img src=x onerror=\"window.__jlxss=1\">"
ANIME_IDS_TEXT = "AniDB 1234"
# Kwaliteitslabel op de detailpagina (JLW-0007, B03-057 W4), bron GET /media/v1/quality/items/{itemId} (Q2).
QUALITY_LABEL = ".jlQualityLabel"
QUALITY_GLOB = "**/media/v1/quality/items/*"
QUALITY_TEXT = "Kwaliteit: 1 probleem – beeld rond 29:01"
# Volgorde in modus mock: eerst de bevinding (label), daarna de negatieve antwoorden (geen label).
QUALITY_SCENARIOS = ("bevinding", "404", "403", "500", "ongeldig", "label_uit")
# De netwerkregel die Chromium zelf logt bij een 4xx/5xx-antwoord; dat is geen fout van de paginacode.
BROWSER_NETWORK_LINE = "Failed to load resource"
# Consolefouten die de stock-webclient 12.4 zelf op de detailpagina van het testnummer geeft (gemeten met
# --modus stock --kwaliteit afwezig, S-G3-25): één per laden. Die tellen niet als fout van de fork-code.
UPSTREAM_DETAIL_ERRORS = ("Cannot read properties of undefined (reading 'Name')",)
# Apparaatprofiel (JLW-0008, B03-065): E1 GET /media/v1/devices/self/advice en E2 PUT /media/v1/devices/self/probe.
DEVICE_ADVICE_GLOB = "**/media/v1/devices/self/advice*"
DEVICE_PROBE_GLOB = "**/media/v1/devices/self/probe*"
MAX_DEVICE_PROBE_BYTES = 65536
DEVICE_PROFILE_FORBIDDEN_STORAGE_PREFIXES = ("jellyLeon.deviceProfile", "jl_device_profile", "jl_probe")
# Scherm "Dit apparaat" (JLW-0010, B03-066): E6 GET /media/v1/devices/self, E7 …/rules/{id}/decision,
# E8 …/reset en E8b …/correction. E1/E2 (…/advice, …/probe) vallen erbuiten en gaan door naar de server.
DEVICE_SELF_GLOB = "**/media/v1/devices/self**"
DEVICE_SELF_PATH = "/media/v1/devices/self"
DEVICE_MENU_LINK = ".jlDeviceMenuLink"
DEVICE_PAGE = "#jlDevicePage .jlDevicePage"
DEVICE_NO_TITLE = "Geen titel met dit formaat gevonden"
DEVICE_KID_TEXT = "Op een kinderprofiel kun je hier niets wijzigen."
DEVICE_MODULE_OFF = "Dit onderdeel is niet beschikbaar op deze server."
SCENES_GLOB = "**/media/v1/search*"
SCENES_PATH = "/media/v1/search"
SCENES_MENU_LINK = "#searchPage .jlScenesMenuLink"
SCENES_PAGE = "#jlScenesPage .jlScenesPage"
SCENES_TERM = "testzin"
SCENES_CUE = "Dit is een testzin uit de mock"
SCENES_START_MS = 65_000
# Enige browseropslag die het scherm mag zetten (contract S-G4-21: lokale opt-in per apparaat).
DEVICE_ALLOWED_STORAGE_PREFIX = "jl_device_client_advice:"
DEVICE_STORAGE_PATTERN = re.compile(r"^jl|jelly.?leon|apparaat|device", re.IGNORECASE)


def utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def auth_value(token: str | None = None, device_id: str = CLIENT["DeviceId"]) -> str:
    client = dict(CLIENT, DeviceId=device_id)
    parts = [f'{key}="{value}"' for key, value in client.items()]
    if token:
        parts.append(f'Token="{token}"')
    return "MediaBrowser " + ", ".join(parts)


@dataclass
class Report:
    mode: str
    base_url: str
    image: str
    started_at: str = field(default_factory=utc_now)
    steps: list[dict] = field(default_factory=list)
    secrets: list[str] = field(default_factory=list)
    facts: dict = field(default_factory=dict)

    def redact(self, text: str) -> str:
        for value in self.secrets:
            if value:
                text = text.replace(value, "***")
        return text

    def add(self, name: str, ok: bool, detail: str) -> bool:
        self.steps.append({"stap": name, "geslaagd": bool(ok), "detail": self.redact(detail), "tijd_utc": utc_now()})
        mark = "OK  " if ok else "FOUT"
        print(f"[{mark}] {name}: {self.redact(detail)}", flush=True)
        return bool(ok)

    @property
    def passed(self) -> bool:
        return bool(self.steps) and all(step["geslaagd"] for step in self.steps)

    def to_json(self) -> dict:
        return {
            "test": "web-client-smoketest",
            "modus": self.mode,
            "server_image": self.image,
            "basis_url": self.base_url,
            "gestart_utc": self.started_at,
            "beeindigd_utc": utc_now(),
            "resultaat": "geslaagd" if self.passed else "mislukt",
            "aantal_stappen": len(self.steps),
            "geslaagd": sum(1 for s in self.steps if s["geslaagd"]),
            "validatie": "Sim-getest (headless Chromium + officiële serverimage; geen echte apparaten, D15)",
            "feiten": self.facts,
            "stappen": self.steps,
        }


class Api:
    def __init__(self, base_url: str, timeout: float = 15.0) -> None:
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout
        # Altijd direct naar de lokale testserver, nooit via een proxy.
        self.opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

    def request(self, method: str, path: str, token: str | None = None, body: object | None = None,
                device_id: str = CLIENT["DeviceId"], headers: dict[str, str] | None = None) -> tuple[int, bytes]:
        """De antwoordheaders van de laatste aanroep staan daarna in `last_headers` (kleine letters)."""
        data = json.dumps(body).encode("utf-8") if body is not None else None
        req = urllib.request.Request(self.base_url + path, data=data, method=method, headers=headers or {})
        req.add_header("Authorization", auth_value(token, device_id))
        self.last_headers: dict[str, str] = {}
        if data is not None:
            req.add_header("Content-Type", "application/json")
        try:
            with self.opener.open(req, timeout=self.timeout) as resp:
                self.last_headers = {k.lower(): v for k, v in resp.headers.items()}
                return resp.status, resp.read()
        except urllib.error.HTTPError as exc:
            return exc.code, exc.read()
        except (urllib.error.URLError, OSError):
            return 0, b""

    def json(self, method: str, path: str, **kwargs) -> tuple[int, object]:
        status, raw = self.request(method, path, **kwargs)
        try:
            return status, json.loads(raw) if raw else None
        except json.JSONDecodeError:
            return status, None

    def raw_get(self, path: str, headers: dict[str, str] | None = None) -> tuple[int, bytes]:
        """GET zonder de standaard-Authorization-header (optioneel met eigen headers, bv. legacy-auth-proeven)."""
        req = urllib.request.Request(self.base_url + path, headers=headers or {})
        try:
            with self.opener.open(req, timeout=self.timeout) as resp:
                return resp.status, resp.read()
        except urllib.error.HTTPError as exc:
            return exc.code, exc.read()
        except (urllib.error.URLError, OSError):
            return 0, b""


def visible_name_check(index_html: bytes, manifest: object, expected: str) -> tuple[bool, str]:
    """Zichtbare naam in <title>, <meta name="application-name"> en manifest.json name/short_name."""
    title_ok = f"<title>{expected}</title>".encode() in index_html
    meta_ok = f'<meta name="application-name" content="{expected}">'.encode() in index_html
    names = (manifest.get("name"), manifest.get("short_name")) if isinstance(manifest, dict) else (None, None)
    ok = title_ok and meta_ok and names == (expected, expected)
    return ok, (f"<title> {'=' if title_ok else '≠'} {expected!r}; application-name {'=' if meta_ok else '≠'} "
                f"{expected!r}; manifest name/short_name = {names[0]!r}/{names[1]!r}")


def server_major(version: object) -> int:
    try:
        return int(str(version).split(".")[0])
    except ValueError:
        return 0


# --------------------------------------------------------------------------------------------- server (docker)

def docker(*args: str, check: bool = True) -> subprocess.CompletedProcess[str]:
    try:
        proc = subprocess.run(["docker", *args], capture_output=True, text=True, check=False)
    except FileNotFoundError:
        proc = subprocess.CompletedProcess(["docker", *args], 127, "", "docker niet gevonden")
    if check and proc.returncode != 0:
        raise RuntimeError(f"docker {' '.join(args[:2])} mislukte: {proc.stderr.strip()}")
    return proc


@dataclass(frozen=True)
class ServerDirs:
    config: Path
    cache: Path
    media: Path
    user: str
    # Optioneel (upgradeproef): map met een testfilm, alleen-lezen gekoppeld op FILMS_PATH.
    films: Path | None = None


def prepare_dirs(work: Path) -> ServerDirs:
    """config/cache (schrijfbaar voor de containergebruiker) en media (alleen-lezen) in een eigen werkmap."""
    config, cache, media = work / "config", work / "cache", work / "media"
    for path in (config, cache, media):
        path.mkdir(parents=True, exist_ok=True)
    make_test_media.make(media)
    for root, dirs, files in os.walk(media):
        os.chmod(root, 0o755)
        for name in files:
            os.chmod(Path(root) / name, 0o644)
    if os.geteuid() == 0:
        # Lokaal als root: draai de server als 568:568 (zoals de TrueNAS-app), nooit als root.
        for path in (config, cache):
            os.chown(path, 568, 568)
        user = "568:568"
    else:
        user = f"{os.getuid()}:{os.getgid()}"
    os.chmod(work, 0o755)
    return ServerDirs(config=config, cache=cache, media=media, user=user)


def start_server(args: argparse.Namespace, dirs: ServerDirs, name: str, fork_web: bool | None = None) -> None:
    """Start de officiële image als 568 (of de huidige gebruiker), zonder capabilities, alleen op 127.0.0.1.

    fork_web=True mount de fork-build over de ingebouwde webclient; False laat de stock-webclient van de image staan.
    """
    if fork_web is None:
        fork_web = args.mode == "fork"
    runner = os.environ.get("JLW_PROEFRUNNER")
    netwerk = ["--network", f"container:{runner}"] if runner else [
        "-p", f"{socket.gethostbyname('localhost')}:{args.port}:8096"
    ]
    cmd = [
        "run", "-d", "--name", name, "--user", dirs.user, "--cap-drop", "ALL",
        "--security-opt", "no-new-privileges", *netwerk,
        "-v", f"{dirs.config}:/config", "-v", f"{dirs.cache}:/cache", "-v", f"{dirs.media}:{LIBRARY_PATH}:ro",
    ]
    if dirs.films is not None:
        cmd += ["-v", f"{dirs.films}:{FILMS_PATH}:ro"]
    if fork_web:
        cmd += ["-v", f"{args.dist.resolve()}:{WEB_DIR_IN_IMAGE}:ro"]
    cmd.append(args.image)
    docker(*cmd)


def stop_server(name: str) -> None:
    docker("rm", "-f", name, check=False)


def wait_healthy(api: Api, timeout_s: float) -> bool:
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        status, body = api.raw_get("/health")
        if status == 200 and body.strip() == b"Healthy":
            return True
        time.sleep(2)
    return False


# --------------------------------------------------------------------------------------------- API-deel

def api_phase(api: Api, args: argparse.Namespace, report: Report, creds: dict) -> dict | None:
    if not report.add("server gezond", wait_healthy(api, args.start_timeout), "GET /health → Healthy"):
        return None
    status, info = api.json("GET", "/System/Info/Public")
    info = info if isinstance(info, dict) else {}
    report.facts["server_productnaam"] = info.get("ProductName")
    report.facts["server_versie"] = info.get("Version")
    report.add(
        "technische identiteit ongewijzigd",
        status == 200 and info.get("ProductName") == "Jellyfin Server" and info.get("Version") == args.expected_version,
        f"ProductName={info.get('ProductName')!r}, Version={info.get('Version')!r} (verwacht {args.expected_version})",
    )
    status, index_html = api.raw_get("/web/index.html")
    if args.mode == "fork":
        expected = (args.dist / "index.html").read_bytes()
        same = status == 200 and index_html == expected
        report.add("fork-build wordt geserveerd", same, f"HTTP {status}; /web/index.html {'=' if same else '≠'} dist/index.html")
    else:
        report.add("stock-webclient wordt geserveerd", status == 200 and b"<html" in index_html.lower(), f"HTTP {status}")
    report.facts["web_index_sha256"] = hashlib.sha256(index_html).hexdigest()
    m_status, manifest = api.json("GET", "/web/manifest.json")
    expected_name = VISIBLE_NAME[args.mode]
    name_ok, name_detail = visible_name_check(index_html, manifest, expected_name)
    label = "fork: de enige merkwijziging, JLW-0002" if args.mode == "fork" else "stock: upstream ongewijzigd"
    report.add(f"zichtbare naam '{expected_name}' ({label})", m_status == 200 and name_ok,
               f"{name_detail} (manifest HTTP {m_status})")

    wizard = [
        ("POST", "/Startup/Configuration", {"UICulture": "nl", "MetadataCountryCode": "NL", "PreferredMetadataLanguage": "nl"}),
        ("GET", "/Startup/User", None),
        ("POST", "/Startup/User", {"Name": creds["admin_user"], "Password": creds["admin_password"]}),
        ("POST", "/Startup/RemoteAccess", {"EnableRemoteAccess": False, "EnableAutomaticPortMapping": False}),
        ("POST", "/Startup/Complete", None),
    ]
    codes = [api.request(method, path, body=body)[0] for method, path, body in wizard]
    if not report.add("eerste-startwizard (API)", all(c in (200, 204) for c in codes), f"HTTP {codes}"):
        return None

    status, auth = api.json("POST", "/Users/AuthenticateByName",
                            body={"Username": creds["admin_user"], "Pw": creds["admin_password"]})
    token = auth.get("AccessToken") if isinstance(auth, dict) else None
    if token:
        report.secrets.append(token)
    if not report.add("beheerder logt in via API", status == 200 and bool(token), f"HTTP {status}"):
        return None
    admin_id = auth["User"]["Id"]
    server_id = auth.get("ServerId", "")

    query = urllib.parse.urlencode({"name": "Muziek", "collectionType": "music", "paths": LIBRARY_PATH, "refreshLibrary": "true"})
    status, _ = api.request("POST", f"/Library/VirtualFolders?{query}", token=token, body={"LibraryOptions": {}})
    report.add("bibliotheek 'Muziek' aanmaken", status in (200, 204), f"HTTP {status}")
    item_id = ""
    deadline = time.monotonic() + args.scan_timeout
    while time.monotonic() < deadline and not item_id:
        items_query = urllib.parse.urlencode({"Recursive": "true", "IncludeItemTypes": "Audio", "userId": admin_id})
        status, body = api.json("GET", f"/Items?{items_query}", token=token)
        if status == 200 and isinstance(body, dict) and body.get("Items"):
            item_id = body["Items"][0]["Id"]
            report.facts["testitem_naam"] = body["Items"][0].get("Name")
            break
        api.request("POST", "/Library/Refresh", token=token)
        time.sleep(3)
    if not report.add("bibliotheekscan vindt het testnummer", bool(item_id), f"item {item_id or 'niet gevonden'}"):
        return None

    status, kid = api.json("POST", "/Users/New", token=token, body={"Name": creds["kid_user"], "Password": creds["kid_password"]})
    kid_id = kid.get("Id") if isinstance(kid, dict) else None
    policy = dict(kid.get("Policy") or {}) if isinstance(kid, dict) else {}
    policy.update({"EnableAllFolders": False, "EnabledFolders": [], "IsAdministrator": False})
    pstatus = api.request("POST", f"/Users/{kid_id}/Policy", token=token, body=policy)[0] if kid_id else 0
    report.add("kinderprofiel zonder bibliotheektoegang", status == 200 and pstatus in (200, 204),
               f"aanmaken HTTP {status}, beleid HTTP {pstatus} (EnableAllFolders=false)")

    status, kid_auth = api.json("POST", "/Users/AuthenticateByName", device_id="jlw-web-smoke-kind",
                                body={"Username": creds["kid_user"], "Pw": creds["kid_password"]})
    kid_token = kid_auth.get("AccessToken") if isinstance(kid_auth, dict) else None
    if kid_token:
        report.secrets.append(kid_token)
    search = urllib.parse.urlencode({"searchTerm": "Sinus", "Recursive": "true", "IncludeItemTypes": "Audio"})
    a_status, a_body = api.json("GET", f"/Items?{search}&userId={admin_id}", token=token)
    k_status, k_body = api.json("GET", f"/Items?{search}&userId={kid_id}", token=kid_token, device_id="jlw-web-smoke-kind")
    a_count = a_body.get("TotalRecordCount") if isinstance(a_body, dict) else None
    k_count = k_body.get("TotalRecordCount") if isinstance(k_body, dict) else None
    report.add("zoeken respecteert server-ACL (API)", a_status == 200 and a_count == 1 and k_status == 200 and k_count == 0,
               f"beheerder {a_count} resultaat, kinderprofiel {k_count} (verwacht 1 / 0)")
    status, _ = api.request("GET", f"/Users/{admin_id}", token=None)
    report.add("zonder token geweigerd", status == 401, f"GET /Users/<id> zonder token → HTTP {status} (verwacht 401)")
    if server_major(info.get("Version")) >= 12:
        legacy_auth_phase(api, report, token, admin_id)
    if getattr(args, "recommendations", None) == "rij":
        enable_recommendations(api, report, token)
    return {"token": token, "admin_id": admin_id, "server_id": server_id, "item_id": item_id, "kid_id": kid_id}


def enable_recommendations(api: Api, report: Report, token: str) -> None:
    """Zet de module Recommendations van de Jelly Leon-plugin aan (alleen met --aanbevelingen rij)."""
    status, raw = api.request("GET", "/media/v1/modules", token=token)
    etag = api.last_headers.get("etag")
    put = 0
    if status == 200 and etag:
        put, raw = api.request("PUT", "/media/v1/modules/recommendations", token=token, body={"enabled": True},
                             headers={"If-Match": etag, "Idempotency-Key": str(uuid.uuid4())})
    report.add("module Recommendations aan (Jelly Leon-plugin)", put == 200,
               f"GET /media/v1/modules HTTP {status}, PUT /media/v1/modules/recommendations HTTP {put}"
               + ("" if put == 200 else f", foutcode {error_code(raw)!r}"))


def error_code(raw: bytes) -> str | None:
    """Het veld `code` (en `details.reason`) uit een foutantwoord van de plugin; nooit de volledige body (geen geheimen)."""
    try:
        body = json.loads(raw)
    except ValueError:
        return None
    if not isinstance(body, dict):
        return None
    reason = body.get("details", {}).get("reason") if isinstance(body.get("details"), dict) else None
    return f"{body.get('code')}/{reason}" if reason else body.get("code")


def recommendations_check(page, expect_row: bool) -> tuple[bool, str]:
    """Startscherm na de time-out van de rij: tien upstream-secties en de eigen rij alleen als die verwacht is.

    Zonder aanbevelingsmodule (stock-server, module uit) geeft /media/v1/recommendations/home 404: dan staat er geen
    eigen sectie en is de sectielijst gelijk aan stock (B03-036, negatief b)."""
    page.wait_for_timeout(REC_SETTLE_MS)
    # Tel de vakken .section0..9 van loadSections: sommige secties (bibliotheekknoppen, recent toegevoegd) halen
    # verticalSection van hun vak af, dus die klasse telt niet betrouwbaar.
    upstream = page.locator(", ".join(
        f"#indexPage .homeSectionsContainer > .section{i}" for i in range(HOME_SECTIONS))).count()
    rows = page.locator(f"#indexPage {REC_ROW}")
    heading = rows.locator("h2")
    title = heading.first.inner_text() if heading.count() else ""
    detail = f"upstream-secties {upstream} (verwacht {HOME_SECTIONS}), eigen rij {rows.count()}, kop {title!r}"
    if expect_row:
        return upstream == HOME_SECTIONS and rows.count() == 1 and title == REC_TITLE, detail
    return upstream == HOME_SECTIONS and rows.count() == 0, detail


def user_data(api: Api, ids: dict) -> object:
    """De kijkgegevens (UserData) van het testnummer voor de voor/na-vergelijking rond de dialogen."""
    status, item = api.json("GET", f"/Items/{ids['item_id']}?userId={ids['admin_id']}", token=ids["token"])
    return item.get("UserData") if status == 200 and isinstance(item, dict) else None


def dialog_requests_check(requests: list[tuple[str, str]], before: object, after: object) -> tuple[bool, str]:
    """Gebruik van de dialogen: schrijven alleen naar de eigen aanbevelings-API, geen verzoek naar een route voor
    kijkgegevens en gelijke UserData voor en na (harde eis: de dialogen schrijven niets in de kijkgeschiedenis)."""
    writes = [f"{method} {url}" for method, url in requests if method != "GET" and REC_API not in url]
    history = [f"{method} {url}" for method, url in requests if HISTORY_WRITE.search(url)]
    detail = (f"{len(requests)} verzoeken, schrijfverzoeken buiten de aanbevelings-API {len(writes)}, kijkgegevensroutes "
              f"{len(history)}; UserData {'gelijk' if before == after else 'ANDERS'} voor en na")
    return not writes and not history and before is not None and before == after, detail


def dialogs_check(page) -> tuple[bool, str]:
    """Opent "Aanbevelingen aanpassen" en, bij een koude start, "Wat kijk je graag?"; wist daarna na het intypen van WIS."""
    row = f"#indexPage {REC_ROW}"
    page.locator(f"{row} .jlRecommendationsAdjust").first.click()
    page.locator(".jlSettingsDialog").wait_for(state="visible", timeout=REC_DIALOG_WAIT_MS)
    page.locator(".jlSettingsDialog .jlForgetButton").wait_for(state="visible", timeout=REC_DIALOG_WAIT_MS)
    forget_disabled = page.locator(".jlSettingsDialog .jlForgetButton").is_disabled()
    steps = [f"aanpassen open, 'Wis mijn aanbevelingsgegevens' uitgeschakeld zonder WIS: {forget_disabled}"]
    page.locator(".jlSettingsDialog .btnCancel").click()
    page.locator(".jlSettingsDialog").wait_for(state="detached", timeout=REC_DIALOG_WAIT_MS)
    cold = page.locator(f"{row} .jlRecommendationsColdStart")
    if cold.count():
        cold.first.click()
        page.locator(".jlOnboardingDialog").wait_for(state="visible", timeout=REC_DIALOG_WAIT_MS)
        page.locator(".jlOnboardingDialog .btnCancel").click()
        page.locator(".jlOnboardingDialog").wait_for(state="detached", timeout=REC_DIALOG_WAIT_MS)
        steps.append("koude start open en dicht")
    else:
        steps.append("geen koude start (kaart afwezig)")
    # "Wis mijn aanbevelingsgegevens": pas na het intypen van WIS; raakt alleen de aanbevelingsgegevens.
    page.locator(f"{row} .jlRecommendationsAdjust").first.click()
    page.locator(".jlSettingsDialog .jlForgetInput").wait_for(state="visible", timeout=REC_DIALOG_WAIT_MS)
    page.locator(".jlSettingsDialog .jlForgetInput").fill("WIS")
    with page.expect_response(lambda r: r.url.endswith("/me/forget"), timeout=REC_DIALOG_WAIT_MS) as resp_info:
        page.locator(".jlSettingsDialog .jlForgetButton").click()
    forget_status = resp_info.value.status
    steps.append(f"wissen na WIS: HTTP {forget_status}")
    page.locator(".jlSettingsDialog .btnCancel").click()
    page.locator(".jlSettingsDialog").wait_for(state="detached", timeout=REC_DIALOG_WAIT_MS)
    return forget_disabled and forget_status == 200, "; ".join(steps)


def anime_mock_handler(item_id: str):
    """Beantwoordt de sectieroute namens een plugin (alleen lokaal, bij --anime mock): één titel van de testserver."""
    body = json.dumps({
        "section": "anime",
        "items": [{"item_id": item_id, "kind": "series", "name": ANIME_XSS,
                   "external_ids": {"AniDB": "1234", ANIME_XSS: ANIME_XSS}}],
        "next_cursor": None,
    })

    def handle(route) -> None:
        route.fulfill(status=200, content_type="application/json", body=body)

    return handle


def anime_check(page, expect_row: bool) -> tuple[bool, str]:
    """Startscherm met de sectie Anime: tien upstream-secties en de eigen sectie alleen als die verwacht is.

    Zonder plugin (stock-server) of met de module uit geeft de route 404: dan is de DOM gelijk aan stock
    (B03-002, negatief a). Met de mock staat er één kaart, met de ID's als tekst en zonder uitgevoerde HTML."""
    if expect_row:
        try:
            page.locator(f"#indexPage {ANIME_ROW} .card").first.wait_for(state="visible", timeout=15000)
        except Exception:  # noqa: BLE001 - de detailregel hieronder toont wat er wel staat
            pass
    else:
        page.wait_for_timeout(2000)
    upstream = page.locator(", ".join(
        f"#indexPage .homeSectionsContainer > .section{i}" for i in range(HOME_SECTIONS))).count()
    rows = page.locator(f"#indexPage {ANIME_ROW}")
    title = rows.locator("h2").first.inner_text() if rows.locator("h2").count() else ""
    cards = rows.locator(".card[data-id]").count()
    ids = rows.locator(".jlAnimeIds").first.inner_text() if rows.locator(".jlAnimeIds").count() else ""
    injected = page.locator(f"#indexPage {ANIME_ROW} img[onerror]").count()
    ran = page.evaluate("() => window.__jlxss === 1")
    detail = (f"upstream-secties {upstream} (verwacht {HOME_SECTIONS}), eigen sectie {rows.count()}, kop {title!r}, "
              f"kaarten {cards}, ID's {ids[:30]!r}, ingevoegde HTML {injected}, script uitgevoerd {ran}")
    if expect_row:
        return (upstream == HOME_SECTIONS and rows.count() == 1 and title == ANIME_TITLE and cards == 1
                and ids.startswith(ANIME_IDS_TEXT) and injected == 0 and not ran), detail
    return upstream == HOME_SECTIONS and rows.count() == 0, detail


def quality_mock_handler(item_id: str, state: dict):
    """Beantwoordt Q2 namens de plugin (alleen lokaal, bij --kwaliteit mock); state["mode"] kiest het antwoord."""
    plain_id = item_id.replace("-", "").lower()
    finding = {"finding_id": "00000000-0000-4000-8000-000000000001", "item_id": plain_id, "type": "decode_error",
               "category": "video", "severity": "hoog", "status": "open", "coverage_level": "2",
               "ranges": [{"start_s": 1741.2, "end_s": 1744.0}], "detector": {"name": "quality.full", "version": "1"},
               "created_at": "2026-12-01T00:00:00Z", "etag": "\"x\""}
    bodies = {
        "bevinding": (200, json.dumps({"item_id": plain_id, "coverage": {"level2": True}, "findings": [finding]})),
        "404": (404, json.dumps({"code": "not_found"})),
        "403": (403, json.dumps({"code": "forbidden"})),
        "500": (500, json.dumps({"code": "internal"})),
        "ongeldig": (200, "kapot{"),
        "label_uit": (200, json.dumps({"item_id": plain_id, "label": None})),
    }

    def handle(route) -> None:
        status, body = bodies[state["mode"]]
        route.fulfill(status=status, content_type="application/json", body=body)

    return handle


def quality_check(page, expect_label: bool) -> tuple[bool, str]:
    """Detailpagina na het laden: het label alleen als het verwacht is, de afspeelknop staat er altijd (upstream)."""
    play = page.locator("button.btnPlay:not(.hide)")
    try:
        play.first.wait_for(state="visible", timeout=30000)
    except Exception:  # noqa: BLE001 - de detailregel hieronder toont wat er wel staat
        pass
    if expect_label:
        try:
            page.locator(QUALITY_LABEL).first.wait_for(state="visible", timeout=15000)
        except Exception:  # noqa: BLE001
            pass
    else:
        page.wait_for_timeout(2000)
    labels = page.locator(QUALITY_LABEL)
    text = labels.first.inner_text() if labels.count() else ""
    detail = f"labels {labels.count()}, tekst {text!r}, afspeelknop {play.count()}"
    if expect_label:
        return labels.count() == 1 and text == QUALITY_TEXT and play.count() >= 1, detail
    return labels.count() == 0 and play.count() >= 1, detail


def quality_console_check(messages: list[tuple[str, str]]) -> tuple[bool, str]:
    """Geen fout of Jelly Leon-waarschuwing van de paginacode; de netwerkregel van de browser en de fouten die
    stock 12.4 zelf geeft (UPSTREAM_DETAIL_ERRORS) tellen apart."""
    network = [t for k, t in messages if k == "error" and t.startswith(BROWSER_NETWORK_LINE)]
    upstream = [t for k, t in messages if k in ("error", "pageerror") and t in UPSTREAM_DETAIL_ERRORS]
    errors = [t for k, t in messages if (k in ("error", "pageerror") and not t.startswith(BROWSER_NETWORK_LINE)
                                         and t not in UPSTREAM_DETAIL_ERRORS)
              or (k == "warning" and "[Jelly Leon]" in t)]
    return not errors, (f"fouten van de paginacode {len(errors)}"
                        f"{': ' + '; '.join(e[:120] for e in errors[:3]) if errors else ''}; "
                        f"bekende upstream-fouten (ook in stock) {len(upstream)}; "
                        f"netwerkregels van de browser (4xx/5xx) {len(network)}")


def device_advice_mock_handler(state: dict, seen_advice: list[dict]):
    """Beantwoordt E1 namens module Devices (alleen lokaal, bij --apparaatprofiel mock)."""
    def handle(route) -> None:
        req = route.request
        seen_advice.append({"method": req.method, "url": req.url})
        mode = state.get("mode", "beperking")
        if mode == "501":
            route.fulfill(status=501, content_type="application/json", body=json.dumps({"code": "not_implemented"}))
            return
        if mode == "404":
            route.fulfill(status=404, content_type="application/json", body=json.dumps({"code": "not_found"}))
            return
        if mode == "uit":
            payload = {
                "device_id": "jlw-smoke-device",
                "advice_version": 1,
                "advice_active": False,
                "role": "jelly_leon_web",
                "rules": [],
                "options": {},
                "probe_requested": True,
            }
            route.fulfill(status=200, content_type="application/json", body=json.dumps(payload))
            return
        payload = {
            "device_id": "jlw-smoke-device",
            "advice_version": 1,
            "advice_active": True,
            "role": "jelly_leon_web",
            "probe_requested": bool(state.get("probe_requested", True)),
            "options": {
                "supportsDolbyVision": True,
                "supportsDts": False,
                "maxAudioChannels": 2,
            },
            "rules": [
                {
                    "rule_id": "r-unconfirmed-enable",
                    "kind": "enable",
                    "scope": {},
                    "effect": {"options": {"supportsDolbyVision": True}},
                    "state": "voorgesteld",
                    "source": "probe",
                    "decided_role": None,
                },
                {
                    "rule_id": "r-restrict-flac",
                    "kind": "restrict",
                    "scope": {"audio_codec": "flac"},
                    "effect": {"direct_play": "deny"},
                    "state": "actief",
                    "source": "handmatig",
                },
            ],
        }
        route.fulfill(
            status=200,
            content_type="application/json",
            headers={"ETag": '"jl-smoke-e1"'},
            body=json.dumps(payload),
        )

    return handle


def device_probe_mock_handler(seen_probes: list[dict]):
    """Beantwoordt E2 namens module Devices (alleen lokaal, bij --apparaatprofiel mock)."""
    def handle(route) -> None:
        req = route.request
        raw = req.post_data_buffer if req.post_data_buffer is not None else (req.post_data or "").encode("utf-8")
        try:
            body = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            body = None
        seen_probes.append({
            "method": req.method,
            "url": req.url,
            "idempotency_key": req.headers.get("idempotency-key") or "",
            "size_bytes": len(raw),
            "body": body,
        })
        route.fulfill(status=202, content_type="application/json", body=json.dumps({"status": "opgenomen"}))

    return handle


def device_self_mock_handler(state: dict, seen: list[dict]):
    """Beantwoordt E6/E7/E8/E8b namens module Devices (alleen lokaal, bij --dit-apparaat mock).

    state["kid"] = True geeft het E6-antwoord van een kinderprofiel (zonder `stats`); andere paden (E1/E2) gaan door."""
    def handle(route) -> None:
        req = route.request
        path = urllib.parse.urlsplit(req.url).path
        tail = path.split(DEVICE_SELF_PATH, 1)[-1]
        if tail not in ("", "/reset", "/correction") and not tail.endswith("/decision"):
            route.fallback()
            return
        raw = req.post_data or ""
        try:
            body = json.loads(raw) if raw else None
        except json.JSONDecodeError:
            body = None
        seen.append({"method": req.method, "tail": tail, "body": body,
                     "if_match": req.headers.get("if-match") or "",
                     "idempotency_key": req.headers.get("idempotency-key") or ""})
        if tail == "" and req.method == "GET":
            detail = {
                "device_id": "o_jlw-smoke", "role": "jelly_leon_web", "client": "Jellyfin Web",
                "client_version": "12.4.0", "state": "actief", "first_seen": "2026-12-01T10:00:00Z",
                "last_seen": "2026-12-06T10:00:00Z", "client_advice": False, "server_correction": None,
                "observed_at": "2026-12-06T10:00:00Z",
                "rules": [
                    {"rule_id": "r-1", "kind": "enable", "scope": {"video_range": "DOVIWithHDR10"},
                     "effect": {"options": {"supportsDolbyVision": True}}, "state": "voorgesteld",
                     "source": "probe", "decided_role": None, "etag": '"r1"'},
                    {"rule_id": "r-2", "kind": "restrict", "scope": {"audio_codec": "flac"},
                     "effect": {"direct_play": "deny"}, "state": "actief", "source": "handmatig",
                     "decided_role": "admin", "decided_at": "2026-12-05T08:00:00Z", "etag": '"r2"'},
                ],
            }
            if not state.get("kid"):
                detail["stats"] = {"starts": 0}
            route.fulfill(status=200, content_type="application/json", headers={"ETag": '"v3"'},
                          body=json.dumps(detail))
        elif tail.endswith("/decision"):
            route.fulfill(status=200, content_type="application/json",
                          body=json.dumps({"rule_id": tail.split("/")[2], "state": "ingetrokken", "etag": '"r9"'}))
        elif tail == "/reset":
            route.fulfill(status=200, content_type="application/json", body=json.dumps({"deleted_rows": 2}))
        else:
            route.fulfill(status=200, content_type="application/json",
                          body=json.dumps({"client_advice": True, "role": "official_app_serverweb"}))

    return handle


def device_storage_check(before: list[str], after: list[str]) -> tuple[bool, str]:
    """Het scherm zet geen eigen browseropslag buiten het contract (alleen de lokale opt-in mag)."""
    added = sorted(set(after) - set(before))
    own = [k for k in added if DEVICE_STORAGE_PATTERN.search(k) and not k.startswith(DEVICE_ALLOWED_STORAGE_PREFIX)]
    return not own, f"nieuwe sleutels {len(added)}, eigen sleutels buiten het contract {own}"


def device_requests_check(seen: list[dict]) -> tuple[bool, str]:
    """E7 (afwijzen van r-2) en E8 (vergeten) zoals het contract ze vraagt; E8b en een confirm gaan er niet uit."""
    decisions = [r for r in seen if r["tail"].endswith("/decision")]
    resets = [r for r in seen if r["tail"] == "/reset"]
    corrections = [r for r in seen if r["tail"] == "/correction"]
    e7_ok = (len(decisions) == 1 and decisions[0]["method"] == "POST" and decisions[0]["tail"] == "/rules/r-2/decision"
             and decisions[0]["body"] == {"decision": "reject"} and decisions[0]["if_match"] == '"r2"'
             and len(decisions[0]["idempotency_key"]) == 36)
    e8_ok = (len(resets) == 1 and resets[0]["method"] == "POST" and resets[0]["body"] == {"confirm": True}
             and bool(resets[0]["idempotency_key"]))
    return e7_ok and e8_ok and not corrections, (
        f"E7 {[(r['tail'], r['body'], r['if_match']) for r in decisions]}, "
        f"E8 {[r['body'] for r in resets]}, E8b {len(corrections)}")


def device_page_mock_phase(page, base: str, ids: dict, report: Report, tag: str, state: dict,
                           seen: list[dict]) -> None:
    """--dit-apparaat mock: menupunt, scherm, proef zonder titel, afwijzen, vergeten en kinderweergave."""
    from playwright.sync_api import Error as PlaywrightError

    keys_js = "() => Object.keys(window.localStorage).concat(Object.keys(window.sessionStorage))"
    before = page.evaluate(keys_js)
    page.goto(f"{base}/web/#/mypreferencesplayback?userId={ids['admin_id']}", wait_until="domcontentloaded")
    link = page.locator(DEVICE_MENU_LINK)
    try:
        link.first.wait_for(state="visible", timeout=30000)
    except PlaywrightError:
        pass
    upstream = page.locator(".settingsContainer .selectContainer").count()
    report.add(f"{tag} Dit apparaat: menupunt op de upstream-pagina Afspelen (E6 200)",
               link.count() == 1 and upstream > 0, f"menupunten {link.count()}, upstream-keuzelijsten {upstream}")
    rules = page.locator(f"{DEVICE_PAGE} li.jlDeviceRule")
    try:
        link.first.click()
        rules.first.wait_for(state="visible", timeout=30000)
    except PlaywrightError:
        pass
    text = page.locator(DEVICE_PAGE).inner_text() if page.locator(DEVICE_PAGE).count() else ""
    ok = (rules.count() == 2 and "Jelly Leon-web" in text and "voorgesteld" in text
          and page.locator(f"{DEVICE_PAGE} [data-rule-id='r-1'] .jlDeviceTrial").count() == 1
          and page.locator(f"{DEVICE_PAGE} .jlDeviceForget").count() == 1)
    report.add(f"{tag} Dit apparaat: rol, regels met staat en knoppen", ok,
               f"regels {rules.count()}, url {page.url.split('#')[-1]}")
    try:
        page.locator(f"{DEVICE_PAGE} [data-rule-id='r-1'] .jlDeviceTrial").click()
        page.get_by_text(DEVICE_NO_TITLE, exact=True).first.wait_for(state="visible", timeout=30000)
        no_title = page.locator(".jlTrialStart").count() == 0
        page.locator(".jlTrialClose").first.click()
    except PlaywrightError:
        no_title = False
    report.add(f"{tag} Dit apparaat (e): geen geschikte titel → melding en geen proef", no_title,
               f"melding {DEVICE_NO_TITLE!r}, beslissingen {sum(r['tail'].endswith('/decision') for r in seen)}")
    try:
        with page.expect_request(lambda r: r.url.endswith("/rules/r-2/decision"), timeout=15000):
            page.locator(f"{DEVICE_PAGE} [data-rule-id='r-2'] .jlDeviceReject").click()
        page.locator(f"{DEVICE_PAGE} .jlDeviceForget").first.wait_for(state="visible", timeout=15000)
        page.locator(f"{DEVICE_PAGE} .jlDeviceForget").click()
        with page.expect_request(lambda r: r.url.endswith(f"{DEVICE_SELF_PATH}/reset"), timeout=15000):
            page.locator(".btnOption[data-id='ok']").first.click()
        page.wait_for_timeout(1000)
    except PlaywrightError as exc:
        report.facts[f"dit_apparaat_fout_{tag}"] = str(exc).splitlines()[0][:200]
    ok, detail = device_requests_check(seen)
    report.add(f"{tag} Dit apparaat: afwijzen (E7 met If-Match en Idempotency-Key) en vergeten na bevestiging (E8)",
               ok, detail)
    ok, detail = device_storage_check(before, page.evaluate(keys_js))
    report.add(f"{tag} Dit apparaat: geen browseropslag buiten het contract", ok, detail)
    state["kid"] = True
    try:
        page.reload(wait_until="domcontentloaded")
        page.get_by_text(DEVICE_KID_TEXT, exact=False).first.wait_for(state="visible", timeout=30000)
        buttons = page.locator(f"{DEVICE_PAGE} button").count()
        boxes = page.locator(f"{DEVICE_PAGE} input").count()
    except PlaywrightError:
        buttons = boxes = -1
    state["kid"] = False
    report.add(f"{tag} Dit apparaat (a): kinderprofiel zonder knoppen of schakelaar", buttons == 0 and boxes == 0,
               f"knoppen {buttons}, invoervelden {boxes}")


def device_page_absent_phase(page, base: str, ids: dict, report: Report, tag: str, fork: bool) -> None:
    """--dit-apparaat afwezig (stock/module uit): geen menupunt, upstream-instellingen ongewijzigd, niets geschreven."""
    from playwright.sync_api import Error as PlaywrightError

    writes: list[str] = []

    def track(req) -> None:
        if DEVICE_SELF_PATH in req.url and req.method != "GET":
            writes.append(f"{req.method} {urllib.parse.urlsplit(req.url).path}")

    statuses: list[int] = []

    def track_response(resp) -> None:
        if urllib.parse.urlsplit(resp.url).path.endswith(DEVICE_SELF_PATH):
            statuses.append(resp.status)

    page.on("request", track)
    page.on("response", track_response)
    page.goto(f"{base}/web/#/mypreferencesplayback?userId={ids['admin_id']}", wait_until="domcontentloaded")
    try:
        page.locator(".settingsContainer .selectContainer").first.wait_for(state="visible", timeout=30000)
    except PlaywrightError:
        pass
    page.wait_for_timeout(3000)
    upstream = page.locator(".settingsContainer .selectContainer").count()
    links = page.locator(DEVICE_MENU_LINK).count()
    report.add(f"{tag} Dit apparaat (g): geen menupunt, upstream-instellingen Afspelen werken",
               links == 0 and upstream > 0, f"menupunten {links}, upstream-keuzelijsten {upstream}")
    if fork:
        page.goto(f"{base}/web/#/jellyleon/apparaat", wait_until="domcontentloaded")
        try:
            page.get_by_text(DEVICE_MODULE_OFF, exact=True).first.wait_for(state="visible", timeout=30000)
            buttons = page.locator(f"{DEVICE_PAGE} button").count()
        except PlaywrightError:
            buttons = -1
        shown = page.locator(DEVICE_PAGE).inner_text()[:160] if page.locator(DEVICE_PAGE).count() else ""
        report.add(f"{tag} Dit apparaat (g): directe route zonder module toont alleen de melding",
                   buttons == 0, f"knoppen {buttons}, E6-statussen {statuses}, url {page.url.split('#')[-1]}, scherm {shown!r}")
    page.remove_listener("request", track)
    page.remove_listener("response", track_response)
    report.add(f"{tag} Dit apparaat (g): geen schrijfverzoek naar module Devices", not writes, f"verzoeken {writes}")


def scenes_mock_handler(state: dict, item_id: str, seen: list[dict]):
    """Beantwoordt GET /media/v1/search namens module subtitles (alleen lokaal, bij --scenes mock).

    state["mode"]: "aan" (normaal), "kind" (alleen lege lijsten, zoals een verborgen item: EX36), "netwerk" (afbreken)."""
    def handle(route) -> None:
        req = route.request
        query = urllib.parse.parse_qs(urllib.parse.urlsplit(req.url).query)
        q = (query.get("q") or [""])[0]
        seen.append({"q": q, "mode": state["mode"]})
        if state["mode"] == "netwerk":
            route.abort()
            return
        items: list[dict] = []
        if state["mode"] == "aan" and q == SCENES_TERM:
            items = [{"item_id": item_id, "name": "Mock-titel", "reason": "ondertiteltekst", "hits_total": 1,
                      "hits": [{"track_key": "emb:1", "language": "nld", "start_ms": SCENES_START_MS,
                                "end_ms": SCENES_START_MS + 2000, "text": SCENES_CUE}]}]
        if state["mode"] == "aan" and q == "fout":
            route.fulfill(status=500, content_type="application/json", body=json.dumps({"code": "internal"}))
            return
        route.fulfill(status=200, content_type="application/json",
                      body=json.dumps({"source": "ondertitels", "total": len(items), "items": items, "next_cursor": None}))

    return handle


def scenes_open_search(page, base: str) -> None:
    from playwright.sync_api import Error as PlaywrightError

    page.goto(f"{base}/web/#/search?query=Sinus", wait_until="domcontentloaded")
    try:
        page.locator(".searchResults").get_by_text(TRACK_NAME).first.wait_for(state="visible", timeout=30000)
    except PlaywrightError:
        pass


def scenes_search(page, term: str) -> None:
    from playwright.sync_api import Error as PlaywrightError

    page.locator(f"{SCENES_PAGE} .jlScenesInput").fill(term)
    page.locator(f"{SCENES_PAGE} .jlScenesSubmit").click()
    try:
        page.wait_for_function(
            "() => { const p = document.querySelector('#jlScenesPage .jlScenesPage'); "
            "return p && p.querySelector('.jlScenesStatus').textContent !== 'Zoeken…' "
            "&& (p.querySelector('.jlScenesStatus').textContent !== 'Typ minstens twee tekens.'); }")
    except PlaywrightError:
        pass


def scenes_mock_phase(page, base: str, ids: dict, report: Report, tag: str, state: dict, seen: list[dict]) -> None:
    """--scenes mock: menupunt, zoeken, afspelen op de tijdcode, leeg, fout, kind (c) en netwerkfout (b)."""
    from playwright.sync_api import Error as PlaywrightError

    scenes_open_search(page, base)
    link = page.locator(SCENES_MENU_LINK)
    try:
        link.first.wait_for(state="visible", timeout=30000)
    except PlaywrightError:
        pass
    report.add(f"{tag} Scènezoeker: menupunt op de upstream-zoekpagina (module aan)", link.count() == 1,
               f"menupunten {link.count()}, zoekverzoeken {[r['q'] for r in seen]}")
    try:
        link.first.click()
        page.locator(f"{SCENES_PAGE} .jlScenesInput").wait_for(state="visible", timeout=30000)
    except PlaywrightError:
        pass
    scenes_search(page, SCENES_TERM)
    text = page.locator(SCENES_PAGE).inner_text() if page.locator(SCENES_PAGE).count() else ""
    shown = (page.locator(f"{SCENES_PAGE} .jlScenesTitle").all_inner_texts(),
             page.locator(f"{SCENES_PAGE} .jlScenesTime").all_inner_texts(),
             page.locator(f"{SCENES_PAGE} .jlScenesCue").all_inner_texts())
    report.add(f"{tag} Scènezoeker: zoekterm geeft titel, tijdcode en cue als reden",
               shown == (["Mock-titel"], ["01:05"], [SCENES_CUE]), f"getoond {shown}")
    started: list[str] = []

    def track(req) -> None:
        if ids["item_id"] in req.url or ids["item_id"] in (req.post_data or ""):
            started.append(f"{req.method} {urllib.parse.unquote(req.url)} {req.post_data or ''}")

    page.on("request", track)
    try:
        page.locator(f"{SCENES_PAGE} .jlScenesPlay").click()
        page.wait_for_timeout(5000)
    except PlaywrightError as exc:
        report.facts[f"scenes_afspelen_fout_{tag}"] = str(exc).splitlines()[0][:200]
    page.remove_listener("request", track)
    ticks = str(SCENES_START_MS * 10_000)
    with_ticks = [r for r in started if ticks in r]
    report.add(f"{tag} Scènezoeker: 'Afspelen vanaf hier' start de upstream-speler op de tijdcode ({ticks} ticks)",
               bool(with_ticks), f"verzoeken met de ticks {len(with_ticks)} van {len(started)}; url {page.url.split('#')[-1]}")
    page.goto(f"{base}/web/#/jellyleon/scenes", wait_until="domcontentloaded")
    page.locator(f"{SCENES_PAGE} .jlScenesInput").wait_for(state="visible", timeout=30000)
    scenes_search(page, "niets")
    empty = page.locator(f"{SCENES_PAGE} .jlScenesStatus").inner_text()
    scenes_search(page, "fout")
    failed = page.locator(f"{SCENES_PAGE} .jlScenesStatus").inner_text()
    report.add(f"{tag} Scènezoeker: toestanden leeg en fout", empty == "Geen treffer" and failed == "Zoeken lukt nu niet.",
               f"leeg {empty!r}, fout {failed!r}")
    state["mode"] = "kind"
    page.reload(wait_until="domcontentloaded")
    page.locator(f"{SCENES_PAGE} .jlScenesInput").wait_for(state="visible", timeout=30000)
    scenes_search(page, SCENES_TERM)
    kid_text = page.locator(SCENES_PAGE).inner_text()
    report.add(f"{tag} Scènezoeker (c): kinderprofiel ziet alleen wat de server geeft, niets aangevuld",
               "Geen treffer" in kid_text and "Mock-titel" not in kid_text and SCENES_CUE not in kid_text
               and page.locator(f"{SCENES_PAGE} .jlScenesPlay").count() == 0, f"scherm {kid_text[:120]!r}")
    state["mode"] = "netwerk"
    scenes_open_search(page, base)
    page.wait_for_timeout(2000)
    upstream = page.locator(".searchResults").get_by_text(TRACK_NAME).count()
    report.add(f"{tag} Scènezoeker (b): netwerkfout in de fork-code laat de upstream-zoekpagina werken",
               upstream > 0 and page.locator(SCENES_MENU_LINK).count() == 0,
               f"upstream-treffers {upstream}, menupunten {page.locator(SCENES_MENU_LINK).count()}")
    state["mode"] = "aan"


def scenes_absent_phase(page, base: str, report: Report, tag: str, fork: bool) -> None:
    """--scenes afwezig (stock/module uit): geen menupunt en geen eigen element in de upstream-zoekpagina."""
    from playwright.sync_api import Error as PlaywrightError

    statuses: list[int] = []

    def track_response(resp) -> None:
        if urllib.parse.urlsplit(resp.url).path.endswith(SCENES_PATH):
            statuses.append(resp.status)

    page.on("response", track_response)
    scenes_open_search(page, base)
    page.wait_for_timeout(3000)
    upstream = page.locator(".searchResults").get_by_text(TRACK_NAME).count()
    own = page.locator("#searchPage [class*='jlScenes']").count()
    report.add(f"{tag} Scènezoeker (a): geen menupunt, upstream-zoekpagina werkt en bevat niets eigens",
               own == 0 and upstream > 0, f"eigen elementen {own}, upstream-treffers {upstream}, statussen {statuses}")
    if fork:
        page.goto(f"{base}/web/#/jellyleon/scenes", wait_until="domcontentloaded")
        try:
            page.locator(f"{SCENES_PAGE} .jlScenesInput").wait_for(state="visible", timeout=30000)
            scenes_search(page, SCENES_TERM)
            shown = page.locator(f"{SCENES_PAGE} .jlScenesStatus").inner_text()
        except PlaywrightError:
            shown = ""
        report.add(f"{tag} Scènezoeker (a): directe route zonder module toont alleen de melding",
                   shown == DEVICE_MODULE_OFF and page.locator(f"{SCENES_PAGE} .jlScenesPlay").count() == 0,
                   f"melding {shown!r}")
    page.remove_listener("response", track_response)


def extract_audio_containers(url: str) -> list[str] | None:
    """Leest DirectPlay-audiocontainers uit `GET /Audio/.../universal?...&Container=...`."""
    if "/Audio/" not in url:
        return None
    parsed = urllib.parse.urlparse(url)
    raw = urllib.parse.parse_qs(parsed.query).get("Container")
    if not raw:
        return None
    return [part.strip().lower() for part in raw[0].split(",") if part.strip()]


def _has_flac(containers: list[str]) -> bool:
    return any(item == "flac" or item.startswith("flac|") for item in containers)


def device_profile_absent_check(probe_reqs: list[dict], audio_urls: list[str], stream_status: int) -> tuple[bool, str]:
    """Bij --apparaatprofiel afwezig (stock/uit): geen E2-probe en upstream-audiocontainers (met flac)."""
    containers = extract_audio_containers(audio_urls[-1]) if audio_urls else None
    has_flac = bool(containers and _has_flac(containers))
    ok = len(probe_reqs) == 0 and has_flac and stream_status in (200, 206)
    return ok, f"probes {len(probe_reqs)}, audiocontainers {len(containers or [])} (flac={has_flac}), stream HTTP {stream_status}"


def device_profile_mock_check(layout: str, advice_reqs: list[dict], probe_reqs: list[dict],
                              audio_urls: list[str], storage_keys: list[str]) -> tuple[bool, str]:
    """Controleert rolbepaling, probe E2 (≤ 64 KiB, eenmalig, Idempotency-Key), beperking (`flac` uit) en opslag."""
    advice_ok = (len(advice_reqs) >= 1
                 and any("role=jelly_leon_web" in r.get("url", "") and "client_version=" in r.get("url", "")
                         for r in advice_reqs))
    probe = probe_reqs[0] if probe_reqs else {}
    probe_body = probe.get("body") if isinstance(probe.get("body"), dict) else {}
    client = probe_body.get("client") if isinstance(probe_body.get("client"), dict) else {}
    probe_ok = (len(probe_reqs) == 1
                and probe.get("method") == "PUT"
                and bool(probe.get("idempotency_key"))
                and 0 < int(probe.get("size_bytes") or 0) <= MAX_DEVICE_PROBE_BYTES
                and bool(probe_body.get("suite_version"))
                and client.get("role") == "jelly_leon_web"
                and client.get("layout") == layout)

    containers = extract_audio_containers(audio_urls[-1]) if audio_urls else None
    has_wav = bool(containers and "wav" in containers)
    has_flac = bool(containers and _has_flac(containers))
    leaked_storage = [
        k for k in storage_keys if any(k.startswith(p) for p in DEVICE_PROFILE_FORBIDDEN_STORAGE_PREFIXES)
    ]

    ok = advice_ok and probe_ok and has_wav and not has_flac and not leaked_storage
    detail = (f"E1 {len(advice_reqs)}, E2 {len(probe_reqs)} (bytes {probe.get('size_bytes')}, layout {client.get('layout')}), "
              f"audiocontainers {len(containers or [])}, wav={has_wav}, flac={has_flac}, opslaglek={len(leaked_storage)}")
    return ok, detail


def official_app_guard_check(device_reqs: list[str], audio_urls: list[str],
                             expected_containers: tuple[str, ...] = ("wav", "flac|flac")) -> tuple[bool, str]:
    """Officiële app zonder marker en zonder opt-in stuurt 0 verzoeken naar E1/E2 en houdt NativeShell-profiel gelijk."""
    containers = extract_audio_containers(audio_urls[-1]) if audio_urls else None
    ok = len(device_reqs) == 0 and tuple(containers or []) == expected_containers
    return ok, f"E1/E2-verzoeken {len(device_reqs)}, audiocontainers={containers}"


def run_device_profile_negative_checks(browser, layout: str, base: str, ids: dict, state: dict,
                                       block_playback_reports: bool, report: Report, tag: str) -> None:
    """Controleert E1-501-terugval en de officiële-app-beveiliging (zonder marker/opt-in) in schone browsercontexten."""
    from playwright.sync_api import Error as PlaywrightError

    item_id = ids["item_id"]
    details_url = f"{base}/web/#/details?id={item_id}&serverId={ids['server_id']}"

    # 1. Negatieve casus E1 501: fallback naar upstreamprofiel (met flac), geen probe, afspelen start zonder paginafout.
    err_ctx = new_context(browser, layout, viewport={"width": 1440, "height": 900},
                          storage_state=state, block_playback_reports=block_playback_reports)
    try:
        err_advice: list[dict] = []
        err_probes: list[dict] = []
        err_audio_urls: list[str] = []
        err_msgs: list[tuple[str, str]] = []
        err_ctx.route(DEVICE_ADVICE_GLOB, device_advice_mock_handler({"mode": "501"}, err_advice))
        err_ctx.route(DEVICE_PROBE_GLOB, device_probe_mock_handler(err_probes))
        err_page = err_ctx.new_page()
        err_page.set_default_timeout(30000)
        err_page.on("request", lambda r: err_audio_urls.append(r.url) if f"/Audio/{item_id}/" in r.url else None)
        err_page.on("console", lambda m: err_msgs.append((m.type, m.text)))
        err_page.on("pageerror", lambda e: err_msgs.append(("pageerror", str(e))))
        err_page.goto(details_url, wait_until="domcontentloaded")
        play = err_page.locator("button.btnPlay:not(.hide)").first
        stream_status = 0
        try:
            play.wait_for(state="visible", timeout=30000)
            with err_page.expect_response(lambda r: f"/Audio/{item_id}/" in r.url, timeout=30000) as resp_info:
                play.click()
            stream_status = resp_info.value.status
        except PlaywrightError:
            stream_status = 0
        containers = extract_audio_containers(err_audio_urls[-1]) if err_audio_urls else None
        console_ok, console_detail = quality_console_check(err_msgs)
        ok = (len(err_advice) >= 1 and len(err_probes) == 0 and bool(containers and _has_flac(containers))
              and stream_status in (200, 206) and console_ok)
        report.add(f"{tag} apparaatprofiel E1 501: veilige terugval naar upstream en afspelen start",
                   ok, f"E1 {len(err_advice)}, E2 {len(err_probes)}, flac={bool(containers and _has_flac(containers))}, "
                       f"stream HTTP {stream_status}; {console_detail}")
    finally:
        err_ctx.close()

    # 2. Negatieve casus NativeShell zonder marker en zonder opt-in: nul E1/E2-verzoeken, profiel bytegelijk.
    app_ctx = new_context(browser, layout, viewport={"width": 1440, "height": 900},
                          storage_state=state, block_playback_reports=block_playback_reports)
    try:
        native_layout = LAYOUTS[layout] or "experimental"
        app_ctx.add_init_script(f"""
            window.NativeShell = {{
                getPlugins: function () {{ return []; }},
                AppHost: {{
                    init: function () {{ return Promise.resolve(); }},
                    supports: function () {{ return false; }},
                    getDefaultLayout: function () {{ return {json.dumps(native_layout)}; }},
                    getDeviceProfile: function () {{
                        return {{
                            DirectPlayProfiles: [
                                {{ Container: 'wav', Type: 'Audio' }},
                                {{ Container: 'flac', Type: 'Audio', AudioCodec: 'flac' }}
                            ],
                            CodecProfiles: [],
                            SubtitleProfiles: [],
                            TranscodingProfiles: [
                                {{ Container: 'mp3', Type: 'Audio', Protocol: 'http', Context: 'Streaming', AudioCodec: 'mp3' }}
                            ]
                        }};
                    }}
                }}
            }};
        """)
        device_reqs: list[str] = []
        app_audio_urls: list[str] = []

        def on_req(req) -> None:
            if "/media/v1/devices/self/" in req.url:
                device_reqs.append(req.url)
            if f"/Audio/{item_id}/" in req.url:
                app_audio_urls.append(req.url)

        app_page = app_ctx.new_page()
        app_page.set_default_timeout(30000)
        app_page.on("request", on_req)
        app_page.goto(details_url, wait_until="domcontentloaded")
        play = app_page.locator("button.btnPlay:not(.hide)").first
        stream_status = 0
        try:
            play.wait_for(state="visible", timeout=30000)
            with app_page.expect_response(lambda r: f"/Audio/{item_id}/" in r.url, timeout=30000) as resp_info:
                play.click()
            stream_status = resp_info.value.status
        except PlaywrightError:
            stream_status = 0
        guard_ok, guard_detail = official_app_guard_check(device_reqs, app_audio_urls)
        report.add(f"{tag} apparaatprofiel officiële app zonder opt-in: 0 E1/E2-verzoeken, profiel ongewijzigd",
                   guard_ok and stream_status in (200, 206),
                   f"stream HTTP {stream_status}; {guard_detail}")
    finally:
        app_ctx.close()


def legacy_auth_phase(api: Api, report: Report, token: str, admin_id: str) -> None:
    """12.x zet EnableLegacyAuthorization standaard uit (BG-01: blijft uit). De webclient gebruikt alleen
    `Authorization: MediaBrowser … Token=…`; de oude vormen moeten geweigerd worden, de nieuwe moet werken."""
    path = f"/Users/{admin_id}"
    probes = {
        "X-Emby-Token": api.raw_get(path, {"X-Emby-Token": token})[0],
        "api_key=": api.raw_get(f"{path}?{urllib.parse.urlencode({'api_key': token})}")[0],
        "X-Emby-Authorization": api.raw_get(path, {"X-Emby-Authorization": auth_value(token)})[0],
        "Authorization": api.raw_get(path, {"Authorization": auth_value(token)})[0],
    }
    legacy_refused = all(probes[key] == 401 for key in ("X-Emby-Token", "api_key=", "X-Emby-Authorization"))
    report.add("legacy-authenticatie uit (12.x-standaard, BG-01)", legacy_refused and probes["Authorization"] == 200,
               ", ".join(f"{key} → HTTP {code}" for key, code in probes.items())
               + " (verwacht 401/401/401/200)")


# --------------------------------------------------------------------------------------------- opslag: herstart/terugzetten

def verify_data(api: Api, report: Report, label: str, creds: dict, ids: dict) -> None:
    """Na herstart of terugzetten: zelfde server, zelfde gebruikers/bibliotheek, stream en server-ACL werken nog."""
    status, info = api.json("GET", "/System/Info/Public")
    server_id = info.get("Id") if isinstance(info, dict) else None
    status_a, auth = api.json("POST", "/Users/AuthenticateByName",
                              body={"Username": creds["admin_user"], "Pw": creds["admin_password"]})
    token = auth.get("AccessToken") if isinstance(auth, dict) else None
    if token:
        report.secrets.append(token)
    item_status, item = (api.json("GET", f"/Items/{ids['item_id']}?userId={ids['admin_id']}", token=token)
                         if token else (0, None))
    same_item = item_status == 200 and isinstance(item, dict) and item.get("Id") == ids["item_id"]
    report.add(
        f"{label}: gegevens behouden",
        status == 200 and server_id == ids["server_id"] and status_a == 200 and bool(token) and same_item,
        f"server-ID {'gelijk' if server_id == ids['server_id'] else 'ANDERS'}; beheerder logt in met hetzelfde "
        f"wachtwoord: HTTP {status_a}; testnummer met hetzelfde ID: HTTP {item_status}",
    )
    s_status, body = (api.request("GET", f"/Audio/{ids['item_id']}/stream?static=true", token=token)
                      if token else (0, b""))
    stream_ok = s_status in (200, 206) and body[:4] == b"RIFF" and len(body) > 1000
    kid_status, kid_auth = api.json("POST", "/Users/AuthenticateByName", device_id="jlw-web-smoke-kind",
                                    body={"Username": creds["kid_user"], "Pw": creds["kid_password"]})
    kid_token = kid_auth.get("AccessToken") if isinstance(kid_auth, dict) else None
    if kid_token:
        report.secrets.append(kid_token)
    search = urllib.parse.urlencode({"searchTerm": "Sinus", "Recursive": "true", "IncludeItemTypes": "Audio"})
    k_status, k_body = (api.json("GET", f"/Items?{search}&userId={ids['kid_id']}", token=kid_token,
                                 device_id="jlw-web-smoke-kind") if kid_token else (0, None))
    k_count = k_body.get("TotalRecordCount") if isinstance(k_body, dict) else None
    report.add(
        f"{label}: stream en server-ACL werken",
        stream_ok and kid_status == 200 and k_status == 200 and k_count == 0,
        f"GET /Audio/<id>/stream → HTTP {s_status}, {len(body)} bytes; kinderprofiel logt in (HTTP {kid_status}) "
        f"en vindt {k_count} resultaten (verwacht 0)",
    )


def served_web(api: Api, args: argparse.Namespace, fork_web: bool) -> tuple[bool, str]:
    """Wordt de juiste webclient geserveerd, met de juiste zichtbare naam (fork "Jelly Leon", stock "Jellyfin")?"""
    status, index_html = api.raw_get("/web/index.html")
    expected = VISIBLE_NAME["fork" if fork_web else "stock"]
    title_ok = f"<title>{expected}</title>".encode() in index_html
    if fork_web:
        same = status == 200 and index_html == (args.dist / "index.html").read_bytes()
        return same and title_ok, (f"HTTP {status}; fork-build {'geserveerd' if same else 'NIET geserveerd'}; "
                                   f"titel {expected!r} {'aanwezig' if title_ok else 'ONTBREEKT'}")
    is_fork = args.mode == "fork" and index_html == (args.dist / "index.html").read_bytes()
    ok = status == 200 and title_ok and not is_fork
    return ok, (f"HTTP {status}; stock-webclient van de image {'geserveerd' if ok else 'NIET geserveerd'}; "
                f"titel {expected!r} {'aanwezig' if title_ok else 'ONTBREEKT'}")


def persistence_phase(api: Api, args: argparse.Namespace, report: Report, creds: dict, ids: dict,
                      dirs: ServerDirs, container: str) -> None:
    stages: list[tuple[str, bool | None]] = [("herstart", None)]
    if args.mode == "fork":
        stages += [("terugzetten naar stock-webclient (zelfde /config)", False),
                   ("weer vooruit naar de fork-build (zelfde /config)", True)]
    for label, fork_web in stages:
        if fork_web is None:
            docker("restart", "-t", "20", container)
            fork_web_now = args.mode == "fork"
        else:
            docker("rm", "-f", container)
            start_server(args, dirs, container, fork_web=fork_web)
            fork_web_now = fork_web
        healthy = wait_healthy(api, args.start_timeout)
        served_ok, detail = served_web(api, args, fork_web_now) if healthy else (False, "server niet gezond")
        if not report.add(f"{label}: server gezond, juiste webclient", healthy and served_ok, detail):
            return
        verify_data(api, report, label, creds, ids)


# --------------------------------------------------------------------------------------------- browserdeel

def wait_for_login_form(page, timeout_s: float = 60.0) -> None:
    """Wacht tot het handmatige aanmeldformulier stabiel zichtbaar is.

    Met verborgen gebruikers toont upstream direct het handmatige formulier, anders eerst gebruikerskaarten met de
    knop 'Handmatig aanmelden'. Tijdens het laden van de pagina wisselt de zichtbaarheid kort; daarom pas verder als
    het veld drie keer achter elkaar (1,5 s) zichtbaar is.
    """
    from playwright.sync_api import Error as PlaywrightError

    deadline = time.monotonic() + timeout_s
    stable = 0
    while time.monotonic() < deadline:
        if page.locator("#txtManualName").is_visible():
            stable += 1
            if stable >= 3:
                return
        else:
            stable = 0
            button = page.locator(".btnManual:visible")
            if button.count() > 0:
                try:
                    button.first.click(timeout=2000)
                except PlaywrightError:
                    pass
        time.sleep(0.5)
    raise RuntimeError("het aanmeldformulier verschijnt niet binnen de tijd")


def ui_login(page, base: str, user: str, password: str) -> None:
    page.goto(f"{base}/web/", wait_until="domcontentloaded")
    wait_for_login_form(page)
    page.locator("#txtManualName").fill(user)
    page.locator("#txtManualPassword").fill(password)
    page.locator(".manualLoginForm .button-submit").click()


def has_no_horizontal_overflow(page) -> tuple[bool, str]:
    width = page.evaluate("() => [document.documentElement.scrollWidth, window.innerWidth]")
    return width[0] <= width[1] + 1, f"scrollWidth {width[0]} px, venster {width[1]} px"


def shot(page, out: Path | None, name: str, kind: str) -> str:
    if out is None or kind == "geen":
        return ""
    path = out / f"{name}.{'jpg' if kind == 'jpeg' else 'png'}"
    if kind == "jpeg":
        page.screenshot(path=str(path), type="jpeg", quality=60, full_page=False)
    else:
        page.screenshot(path=str(path), full_page=False)
    return path.name


PLAYBACK_REPORTS_GLOB = "**/Sessions/Playing**"


def new_context(browser, layout: str, block_playback_reports: bool = False, on_report=None, **kwargs):
    """Browsercontext in de gevraagde layout; Legacy via de upstream-instelling `layout` in localStorage.

    block_playback_reports=True onderschept de afspeelmeldingen van de webclient (POST /Sessions/Playing,
    …/Progress, …/Stopped) en beantwoordt ze met 204 zonder ze naar de server te sturen. Zo wijzigt een proef die de
    kijkgegevens vóór/na vergelijkt (upgradeproef) die gegevens niet zelf door af te spelen (PlayCount,
    LastPlayedDate, hervatpunt). on_report(request) krijgt elke onderschepte melding.
    """
    context = browser.new_context(locale="nl-NL", **kwargs)
    setting = LAYOUTS[layout]
    if setting:
        context.add_init_script(f"window.localStorage.setItem('layout', {json.dumps(setting)});")
    if block_playback_reports:
        def intercept(route) -> None:
            if on_report is not None:
                on_report(route.request)
            route.fulfill(status=204, body="")

        context.route(PLAYBACK_REPORTS_GLOB, intercept)
    return context


def layout_check(page, layout: str) -> tuple[bool, str]:
    """Modern toont de MUI-AppBar (apps/modern), Legacy niet (apps/legacy met .skinHeader)."""
    app_bars = page.locator("header.MuiAppBar-root").count()
    saved = page.evaluate("() => window.localStorage.getItem('layout')")
    ok = app_bars >= 1 if layout == "modern" else app_bars == 0
    return ok, f"MUI-AppBar: {app_bars}, opgeslagen layout: {saved!r}"


def web_identity_check(api: Api, ids: dict, expected_version: str, storage_keys: list[str]) -> tuple[bool, str]:
    """De webclient meldt zich bij de server als "Jellyfin Web" met de upstream-versie (ADR-0003, ADR-0005)."""
    status, sessions = api.json("GET", "/Sessions", token=ids["token"])
    sessions = sessions if isinstance(sessions, list) else []
    web = [s for s in sessions if s.get("Client") != CLIENT["Client"]]
    clients = sorted({f"{s.get('Client')} {s.get('ApplicationVersion')}" for s in web})
    ok = (status == 200 and bool(web)
          and all(s.get("Client") == WEB_CLIENT_NAME and s.get("ApplicationVersion") == expected_version for s in web)
          and "jellyfin_credentials" in storage_keys)
    return ok, (f"/Sessions (HTTP {status}): {', '.join(clients) or 'geen browsersessie'}; "
                f"localStorage jellyfin_credentials {'aanwezig' if 'jellyfin_credentials' in storage_keys else 'ONTBREEKT'}")


def ui_phase(base: str, args: argparse.Namespace, report: Report, creds: dict, ids: dict,
             layout: str = "modern", api: Api | None = None, block_playback_reports: bool = False) -> None:
    """Gebruikersreizen in een echte browser. block_playback_reports: zie new_context (upgradeproef)."""
    from playwright.sync_api import Error as PlaywrightError
    from playwright.sync_api import sync_playwright

    out = args.output
    tag = f"[{layout.capitalize()}]"
    prefix = f"{args.mode}-{layout}"
    api = api or Api(base)
    with sync_playwright() as pw:
        launch = {"executable_path": args.chromium} if args.chromium else {}
        browser = pw.chromium.launch(**launch)
        report.facts["browser"] = f"Chromium {browser.version} (headless)"
        try:
            context = new_context(browser, layout, viewport={"width": 1440, "height": 900},
                                  block_playback_reports=block_playback_reports)
            if getattr(args, "anime", None) == "mock":
                context.route(ANIME_GLOB, anime_mock_handler(ids["item_id"]))
            quality = getattr(args, "quality", None)
            quality_state = {"mode": QUALITY_SCENARIOS[0]}
            if quality == "mock":
                context.route(QUALITY_GLOB, quality_mock_handler(ids["item_id"], quality_state))
            device_profile = getattr(args, "device_profile", None)
            dp_state = {"mode": "beperking", "probe_requested": True}
            dp_advice_reqs: list[dict] = []
            dp_probe_reqs: list[dict] = []
            dp_audio_urls: list[str] = []
            if device_profile == "mock":
                context.route(DEVICE_ADVICE_GLOB, device_advice_mock_handler(dp_state, dp_advice_reqs))
                context.route(DEVICE_PROBE_GLOB, device_probe_mock_handler(dp_probe_reqs))
            this_device = getattr(args, "this_device", None)
            td_state = {"kid": False}
            td_seen: list[dict] = []
            if this_device == "mock":
                context.route(DEVICE_SELF_GLOB, device_self_mock_handler(td_state, td_seen))
            scenes = getattr(args, "scenes", None)
            sc_state = {"mode": "aan"}
            sc_seen: list[dict] = []
            if scenes == "mock":
                context.route(SCENES_GLOB, scenes_mock_handler(sc_state, ids["item_id"], sc_seen))
            page = context.new_page()
            if device_profile is not None:
                def track_device_profile_req(req) -> None:
                    if device_profile == "afwezig" and "/media/v1/devices/self/probe" in req.url:
                        dp_probe_reqs.append({"method": req.method, "url": req.url})
                    if f"/Audio/{ids['item_id']}/" in req.url:
                        dp_audio_urls.append(req.url)

                page.on("request", track_device_profile_req)
            page.set_default_timeout(30000)

            page.goto(f"{base}/web/", wait_until="domcontentloaded")
            wait_for_login_form(page)
            dutch = [text for text in ("Meld je aan", "Aanmelden", "Gebruiker", "Wachtwoord")
                     if page.get_by_text(text, exact=True).count() > 0]
            report.add(f"{tag} aanmeldpagina in het Nederlands (browser nl-NL)", len(dutch) >= 3,
                       f"gevonden: {', '.join(dutch) or 'geen'}")
            shot(page, out, f"{prefix}-1440-aanmelden", args.screenshots)

            ui_login(page, base, creds["admin_user"], creds["admin_password"] + "-fout")
            toast = page.get_by_text("Ongeldige gebruikersnaam of wachtwoord", exact=False)
            try:
                toast.first.wait_for(state="visible", timeout=15000)
                rejected = "#/home" not in page.url
            except PlaywrightError:
                rejected = False
            report.add(f"{tag} fout wachtwoord geweigerd (negatieve test)", rejected,
                       f"melding zichtbaar, url {page.url.split('#')[-1]}")

            ui_login(page, base, creds["admin_user"], creds["admin_password"])
            page.wait_for_selector("#indexPage:not(.hide)", timeout=60000)
            library = page.locator("#indexPage").get_by_text("Muziek", exact=True)
            try:
                library.first.wait_for(state="visible", timeout=30000)
                home_ok = True
            except PlaywrightError:
                home_ok = False
            report.add(f"{tag} inloggen → startscherm met bibliotheek", home_ok, f"url {page.url.split('#')[-1]}")
            ok, detail = layout_check(page, layout)
            report.add(f"{tag} layout actief ({'standaard' if LAYOUTS[layout] is None else LAYOUTS[layout]})", ok, detail)
            storage_keys = page.evaluate("() => Object.keys(window.localStorage)")
            ok, detail = web_identity_check(api, ids, args.expected_version, storage_keys)
            report.add(f"{tag} technische identiteit webclient ongewijzigd ('{WEB_CLIENT_NAME}')", ok, detail)
            # Alleen in deze smoketest (--aanbevelingen); de upgradeproef heeft de optie niet en slaat dit over.
            expected = getattr(args, "recommendations", None)
            if expected is not None:
                ok, detail = recommendations_check(page, expected == "rij")
                report.add(f"{tag} startschermrij aanbevelingen "
                           f"{'zichtbaar' if expected == 'rij' else 'afwezig, secties als stock'}", ok, detail)
            if expected == "rij":
                seen: list[tuple[str, str]] = []

                def record(request) -> None:
                    seen.append((request.method, request.url))

                before = user_data(api, ids)
                page.on("request", record)
                try:
                    ok, detail = dialogs_check(page)
                except PlaywrightError as exc:
                    ok, detail = False, str(exc).splitlines()[0][:200]
                page.remove_listener("request", record)
                report.add(f"{tag} dialogen aanbevelingen openen, sluiten en wissen (W-3, W-4)", ok, detail)
                ok, detail = dialog_requests_check(seen, before, user_data(api, ids))
                report.add(f"{tag} dialogen schrijven niets in kijkgeschiedenis (voor/na)", ok, detail)
            anime = getattr(args, "anime", None)
            if anime is not None:
                ok, detail = anime_check(page, anime == "mock")
                report.add(f"{tag} startschermsectie anime "
                           f"{'zichtbaar (mock van de route)' if anime == 'mock' else 'afwezig, secties als stock'}",
                           ok, detail)
            shot(page, out, f"{prefix}-1440-startscherm", args.screenshots)
            state = context.storage_state()
            if this_device == "mock":
                device_page_mock_phase(page, base, ids, report, tag, td_state, td_seen)
                shot(page, out, f"{prefix}-1440-dit-apparaat-kind", args.screenshots)
            elif this_device == "afwezig":
                device_page_absent_phase(page, base, ids, report, tag, args.mode == "fork")
            if scenes == "mock":
                scenes_mock_phase(page, base, ids, report, tag, sc_state, sc_seen)
            elif scenes == "afwezig":
                scenes_absent_phase(page, base, report, tag, args.mode == "fork")

            page.goto(f"{base}/web/#/search?query=Sinus", wait_until="domcontentloaded")
            try:
                page.locator(".searchResults").get_by_text(TRACK_NAME).first.wait_for(state="visible", timeout=30000)
                found = True
            except PlaywrightError:
                found = False
            report.add(f"{tag} zoeken vindt het testnummer (UI)", found, f"zoekterm 'Sinus' → {TRACK_NAME!r}")
            shot(page, out, f"{prefix}-1440-zoeken", args.screenshots)

            item_id = ids["item_id"]
            messages: list[tuple[str, str]] = []
            if quality is not None or device_profile is not None:
                page.on("console", lambda m: messages.append((m.type, m.text)))
                page.on("pageerror", lambda e: messages.append(("pageerror", str(e))))
            page.goto(f"{base}/web/#/details?id={item_id}&serverId={ids['server_id']}", wait_until="domcontentloaded")
            if quality is not None:
                for index, mode in enumerate(QUALITY_SCENARIOS if quality == "mock" else ("afwezig",)):
                    quality_state["mode"] = mode if quality == "mock" else ""
                    if index:
                        page.reload(wait_until="domcontentloaded")
                    ok, detail = quality_check(page, mode == "bevinding")
                    report.add(f"{tag} kwaliteitslabel detailpagina: "
                               f"{'zichtbaar (mock van Q2)' if mode == 'bevinding' else 'geen label, pagina als upstream'}"
                               f" ({mode})", ok, detail)
                    if mode == "bevinding":
                        shot(page, out, f"{prefix}-1440-details-kwaliteit", args.screenshots)
                ok, detail = quality_console_check(messages)
                report.add(f"{tag} detailpagina zonder consolefout (kwaliteitslabel)", ok, detail)
            if expected == "rij":
                # W-5 "Meer zoals dit": het upstream-blok blijft ongewijzigd in de detailpagina (hier niets gebouwd).
                similar = page.locator("#similarCollapsible")
                try:
                    similar.wait_for(state="attached", timeout=REC_DIALOG_WAIT_MS)
                except PlaywrightError:
                    pass  # count() hieronder meldt dan 0
                report.add(f"{tag} detailpagina: upstream-blok 'Meer zoals dit' aanwezig (W-5, ongewijzigd)",
                           similar.count() == 1, f"#similarCollapsible: {similar.count()} (verborgen bij een muziekitem is upstream-gedrag)")
            play = page.locator("button.btnPlay:not(.hide)").first
            stream_status = 0
            try:
                play.wait_for(state="visible", timeout=30000)
                shot(page, out, f"{prefix}-1440-details", args.screenshots)
                with page.expect_response(lambda r: f"/Audio/{item_id}/" in r.url, timeout=30000) as resp_info:
                    play.click()
                stream_status = resp_info.value.status
            except PlaywrightError as exc:
                report.facts[f"afspelen_fout_{layout}"] = str(exc).splitlines()[0][:200]
            report.add(f"{tag} detailpagina → afspelen start een stream", stream_status in (200, 206),
                       f"GET /Audio/<id>/… → HTTP {stream_status} (verwacht 200/206)")
            if device_profile == "afwezig":
                ok, detail = device_profile_absent_check(dp_probe_reqs, dp_audio_urls, stream_status)
                report.add(f"{tag} apparaatprofiel afwezig (stock/uit): geen E2-probe, upstreamprofiel", ok, detail)
                ok, detail = quality_console_check(messages)
                report.add(f"{tag} detailpagina zonder consolefout (apparaatprofiel)", ok, detail)
            elif device_profile == "mock":
                deadline = time.monotonic() + 5.0
                while not dp_probe_reqs and time.monotonic() < deadline:
                    page.wait_for_timeout(100)
                dp_storage_keys = page.evaluate(
                    "() => Object.keys(window.localStorage).concat(Object.keys(window.sessionStorage))"
                )
                ok, detail = device_profile_mock_check(layout, dp_advice_reqs, dp_probe_reqs, dp_audio_urls, dp_storage_keys)
                report.add(f"{tag} apparaatprofiel (mock E1/E2): beperking actief, probe <= 64 KiB, geen persistente meting",
                           ok, detail)
                ok, detail = quality_console_check(messages)
                report.add(f"{tag} apparaatprofiel zonder consolefout", ok, detail)
                run_device_profile_negative_checks(browser, layout, base, ids, state, block_playback_reports, report, tag)
            context.close()

            kid_context = new_context(browser, layout, viewport={"width": 1440, "height": 900},
                                      block_playback_reports=block_playback_reports)
            kid_page = kid_context.new_page()
            kid_page.set_default_timeout(30000)
            ui_login(kid_page, base, creds["kid_user"], creds["kid_password"])
            kid_page.wait_for_selector("#indexPage:not(.hide)", timeout=60000)
            kid_page.goto(f"{base}/web/#/search?query=Sinus", wait_until="domcontentloaded")
            try:
                kid_page.get_by_text("Geen resultaten gevonden", exact=False).first.wait_for(state="visible", timeout=30000)
                hidden = kid_page.locator(".searchResults").get_by_text(TRACK_NAME).count() == 0
            except PlaywrightError:
                hidden = False
            report.add(f"{tag} kinderprofiel ziet de titel niet in zoekresultaten (UI)", hidden,
                       "melding 'Geen resultaten gevonden', geen testnummer zichtbaar")
            shot(kid_page, out, f"{prefix}-1440-kind-zoeken", args.screenshots)
            kid_context.close()

            for width, height in VIEWPORTS:
                mobile = width < 768
                ctx = new_context(browser, layout, viewport={"width": width, "height": height},
                                  is_mobile=mobile, has_touch=mobile, storage_state=state,
                                  block_playback_reports=block_playback_reports)
                vpage = ctx.new_page()
                vpage.set_default_timeout(30000)
                vpage.goto(f"{base}/web/#/home", wait_until="domcontentloaded")
                try:
                    vpage.locator("#indexPage:not(.hide)").get_by_text("Muziek", exact=True).first.wait_for(
                        state="visible", timeout=45000
                    )
                    rendered = True
                except PlaywrightError:
                    rendered = False
                no_overflow, detail = has_no_horizontal_overflow(vpage)
                name = shot(vpage, out, f"{prefix}-{width}-startscherm", args.screenshots)
                report.add(f"{tag} startscherm {width}px zonder horizontale overloop", rendered and no_overflow,
                           f"{detail}{'; ' + name if name else ''}")
                ctx.close()
        finally:
            browser.close()


# --------------------------------------------------------------------------------------------- hoofdprogramma

def playback_part(api: Api, args: argparse.Namespace, report: Report, creds: dict, ids: dict, base: str) -> None:
    """--afspelen: testfilm in een eigen bibliotheek, daarna de afspeelproef per layout (terugval_proef.py)."""
    import terugval_proef  # noqa: PLC0415 - alleen nodig bij --afspelen

    film_id = terugval_proef.films_library(api, report, ids["token"], ids["admin_id"], args.scan_timeout)
    if not film_id:
        return
    status, item = api.json("GET", f"/Items/{film_id}?userId={ids['admin_id']}", token=ids["token"])
    film_name = item.get("Name", "") if status == 200 and isinstance(item, dict) else ""
    for layout in args.layouts:
        try:
            terugval_proef.playback_phase(base, args, report, creds, ids, film_id, film_name, layout)
        except Exception as exc:  # noqa: BLE001 - elke browserfout is een mislukte stap
            report.add(f"[{layout.capitalize()}] afspeelproef zonder onverwachte fout", False,
                       f"{type(exc).__name__}: {str(exc).splitlines()[0][:300]}")
    terugval_proef.summary(report)


def segments_part(api: Api, args: argparse.Namespace, report: Report, creds: dict, ids: dict, base: str) -> None:
    """--segmenten: testfilm in een eigen bibliotheek, daarna de proef van de segmentenplugin per layout."""
    import segmenten_proef  # noqa: PLC0415 - alleen nodig bij --segmenten
    import terugval_proef  # noqa: PLC0415

    film_id = terugval_proef.films_library(api, report, ids["token"], ids["admin_id"], args.scan_timeout)
    if not film_id:
        return
    for layout in args.layouts:
        try:
            segmenten_proef.segmenten_phase(base, args, report, creds, ids, film_id, layout)
        except Exception as exc:  # noqa: BLE001 - elke browserfout is een mislukte stap
            report.add(f"[{layout.capitalize()}] segmentenproef zonder onverwachte fout", False,
                       f"{type(exc).__name__}: {' | '.join(str(exc).splitlines()[:12])[:900]}")


def skip_part(api: Api, args: argparse.Namespace, report: Report, creds: dict, ids: dict, base: str) -> None:
    """--overslaan: testfilm in een eigen bibliotheek, daarna de skip-proef per layout (skip_proef.py)."""
    import skip_proef  # noqa: PLC0415 - alleen nodig bij --overslaan
    import terugval_proef  # noqa: PLC0415

    film_id = terugval_proef.films_library(api, report, ids["token"], ids["admin_id"], args.scan_timeout)
    if not film_id:
        return
    creds["tweede_user"], creds["tweede_password"] = "jl-tweede", secrets.token_urlsafe(18)
    report.secrets.append(creds["tweede_password"])
    status, _ = api.json("POST", "/Users/New", token=ids["token"],
                         body={"Name": creds["tweede_user"], "Password": creds["tweede_password"]})
    report.add("tweede gewone gebruiker voor de SyncPlay-proef", status == 200, f"HTTP {status}")
    for layout in args.layouts:
        try:
            skip_proef.skip_phase(base, args, report, creds, ids, film_id, layout)
        except Exception as exc:  # noqa: BLE001 - elke browserfout is een mislukte stap
            report.add(f"[{layout.capitalize()}] skip-proef zonder onverwachte fout", False,
                       f"{type(exc).__name__}: {str(exc).splitlines()[0][:300]}")


def toelating_part(api: Api, args: argparse.Namespace, report: Report, creds: dict, ids: dict, base: str) -> None:
    """--toelating: testfilm in een eigen bibliotheek, daarna de proef van het capaciteitsadvies per layout."""
    import terugval_proef  # noqa: PLC0415
    import toelating_proef  # noqa: PLC0415 - alleen nodig bij --toelating

    film_id = terugval_proef.films_library(api, report, ids["token"], ids["admin_id"], args.scan_timeout)
    if not film_id:
        return
    for layout in args.layouts:
        try:
            toelating_proef.toelating_phase(base, args, report, creds, ids, film_id, layout)
        except Exception as exc:  # noqa: BLE001 - elke browserfout is een mislukte stap
            report.add(f"[{layout.capitalize()}] toelatingproef zonder onverwachte fout", False,
                       f"{type(exc).__name__}: {' | '.join(str(exc).splitlines()[:12])[:900]}")


def livetv_part(api: Api, args: argparse.Namespace, report: Report, creds: dict, ids: dict, base: str) -> None:
    """--livetv: overlapwaarschuwing en opnamestatus (B03-012 webdeel) per layout; routes in de browser nagebootst."""
    import livetv_proef  # noqa: PLC0415 - alleen nodig bij --livetv

    for layout in args.layouts:
        try:
            livetv_proef.livetv_phase(base, args, report, creds, ids, layout)
        except Exception as exc:  # noqa: BLE001 - elke browserfout is een mislukte stap
            report.add(f"[{layout.capitalize()}] livetv-proef zonder onverwachte fout", False,
                       f"{type(exc).__name__}: {' | '.join(str(exc).splitlines()[:12])[:900]}")


def subtitles_part(args: argparse.Namespace, report: Report, creds: dict, ids: dict, base: str) -> None:
    """--ondertitels: ingang, dialoog W2 en editor W3 (S-P5-120/121) per layout; routes in de browser nagebootst."""
    import ondertitels_proef  # noqa: PLC0415 - alleen nodig bij --ondertitels

    for layout in args.layouts:
        ondertitels_proef.ondertitels_phase(base, args, report, creds, ids, layout)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Web-client-smoketest (headless Chromium, officiële serverimage).")
    parser.add_argument("--modus", dest="mode", choices=("fork", "stock"), default="fork")
    parser.add_argument("--dist", type=Path, default=REPO_ROOT / "dist", help="productiebuild (modus fork)")
    parser.add_argument("--image", default=DEFAULT_IMAGE)
    parser.add_argument("--poort", dest="port", type=int, default=38097)
    parser.add_argument("--url", help="server draait al op deze URL (geen docker starten)")
    parser.add_argument("--verwachte-versie", dest="expected_version", default=None,
                        help="standaard: upstream_version uit tools/jelly-leon-web/baseline.json")
    parser.add_argument("--uitvoer", dest="output", type=Path, default=None, help="map voor rapport en schermafbeeldingen")
    parser.add_argument("--schermafbeeldingen", dest="screenshots", choices=("jpeg", "png", "geen"), default="jpeg")
    parser.add_argument("--chromium", default=os.environ.get("JLW_CHROMIUM") or None, help="pad naar Chromium (optioneel)")
    parser.add_argument("--start-timeout", type=float, default=180.0)
    parser.add_argument("--scan-timeout", type=float, default=120.0)
    parser.add_argument("--houd-server", dest="keep", action="store_true", help="container na afloop laten staan")
    parser.add_argument("--zonder-herstart", dest="skip_restart", action="store_true",
                        help="herstart-/terugzetcontroles overslaan (sneller; niet in CI)")
    parser.add_argument("--aanbevelingen", dest="recommendations", choices=("afwezig", "rij"), default="afwezig",
                        help="afwezig: server zonder aanbevelingsmodule (stock-image), geen eigen rij; "
                             "rij: Jelly Leon-image, module aanzetten en de rij verwachten (alleen modus fork)")
    parser.add_argument("--anime", choices=("afwezig", "mock"), default=None,
                        help="afwezig: geen eigen sectie Anime (stock-server, route 404); "
                             "mock: de sectieroute wordt in de browser beantwoord (alleen lokaal, B03-002)")
    parser.add_argument("--kwaliteit", dest="quality", choices=("afwezig", "mock"), default=None,
                        help="afwezig: geen kwaliteitslabel (stock-server, Q2 404) en geen consolefout; "
                             "mock: Q2 wordt in de browser beantwoord (alleen lokaal, B03-057 W4)")
    parser.add_argument("--apparaatprofiel", dest="device_profile", choices=("afwezig", "mock"), default=None,
                        help="afwezig: geen E2-probe, upstreamprofiel bij stock-server/uit; "
                             "mock: E1/E2 in browser beantwoord + 501/NativeShell-controles (alleen lokaal, B03-065)")
    parser.add_argument("--afspelen", dest="playback", choices=("afwezig", "mock"), default=None,
                        help="afwezig: testfilm speelt zonder verzoek naar E3/E4/E5 (stock of plugin niet geladen); "
                             "mock: afspeelplugin geladen, Direct Play hangt, terugval gemeten (JLT-41, alleen fork)")
    parser.add_argument("--dit-apparaat", dest="this_device", choices=("afwezig", "mock"), default=None,
                        help="afwezig: geen menupunt 'Dit apparaat' (stock/module uit, upstream-pagina ongewijzigd); "
                             "mock: E6/E7/E8/E8b in de browser beantwoord (alleen lokaal, B03-066 W4/W5)")
    parser.add_argument("--scenes", dest="scenes", choices=("afwezig", "mock"), default=None,
                        help="afwezig: geen menupunt en niets eigens op de upstream-zoekpagina (stock/module uit); "
                             "mock: GET /media/v1/search in de browser beantwoord (alleen lokaal, B03-008)")
    parser.add_argument("--overslaan", dest="skip", choices=("afwezig", "mock"), default=None,
                        help="afwezig: stock/module uit, de skip-knop is gelijk aan upstream; mock: segmenten en route 17 "
                             "in de browser beantwoord, met SyncPlay-groep (alleen lokaal, B03-076)")
    parser.add_argument("--segmenten", dest="segments", choices=("afwezig", "mock"), default=None,
                        help="afwezig: plugin niet geladen, geen hint, geen knop en geen verzoek; mock: routes van module "
                             "Segments in de browser beantwoord (alleen lokaal, B03-075/B03-076, S-G4-46)")
    parser.add_argument("--toelating", dest="toelating", choices=("afwezig", "mock"), default=None,
                        help="afwezig: plugin niet geladen, geen verzoek naar E19 en geen dialoog; mock: E19 in de browser "
                             "beantwoord, groep echt (alleen lokaal, B03-025 webdeel, S-G4-43)")
    parser.add_argument("--livetv", dest="livetv", choices=("afwezig", "mock"), default=None,
                        help="afwezig: module uit (404), editor en opnamen-tab gelijk aan stock; mock: routes van S-G4-53 in de "
                             "browser beantwoord (alleen lokaal, B03-012 webdeel, S-G4-54)")
    parser.add_argument("--ondertitels", dest="ondertitels", choices=("afwezig", "mock"), default=None,
                        help="afwezig: geen ingang 'Ondertitels (Jelly Leon)' (stock/module uit, 404) en geen consolefout; "
                             "mock: routes van module Subtitles in de browser beantwoord (alleen lokaal, S-P5-120/121)")
    parser.add_argument("--terugval-runs", dest="fallback_runs", type=int, default=5,
                        help="aantal gemeten terugvallen per layout bij --afspelen mock (JLT-41)")
    parser.add_argument("--layouts", default="modern,legacy",
                        help="browserdeel per layout, kommagescheiden (modern = 12.x-standaard, legacy = desktop-legacy)")
    return parser


def parse_layouts(text: str) -> list[str]:
    layouts = [item.strip() for item in text.split(",") if item.strip()]
    unknown = [item for item in layouts if item not in LAYOUTS]
    if not layouts or unknown:
        raise ValueError(f"onbekende layout(s) {unknown or text!r}; kies uit {', '.join(LAYOUTS)}")
    return list(dict.fromkeys(layouts))


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        args.layouts = parse_layouts(args.layouts)
    except ValueError as exc:
        print(f"FOUT: {exc}", file=sys.stderr)
        return 3
    if args.expected_version is None:
        baseline = json.loads((REPO_ROOT / "tools/jelly-leon-web/baseline.json").read_text(encoding="utf-8"))
        args.expected_version = baseline["upstream_version"]
    if args.playback == "mock" and args.mode != "fork":
        print("FOUT: --afspelen mock kan alleen met --modus fork (de stock-webclient heeft geen afspeelplugin)", file=sys.stderr)
        return 3
    if args.this_device == "mock" and args.mode != "fork":
        print("FOUT: --dit-apparaat mock kan alleen met --modus fork (de stock-webclient heeft dat scherm niet)", file=sys.stderr)
        return 3
    if args.scenes == "mock" and args.mode != "fork":
        print("FOUT: --scenes mock kan alleen met --modus fork (de stock-webclient heeft de scènezoeker niet)", file=sys.stderr)
        return 3
    if args.skip == "mock" and args.mode != "fork":
        print("FOUT: --overslaan mock kan alleen met --modus fork (de stock-webclient heeft de skip-haken niet)", file=sys.stderr)
        return 3
    if args.segments == "mock" and args.mode != "fork":
        print("FOUT: --segmenten mock kan alleen met --modus fork (de stock-webclient heeft de plugin niet)", file=sys.stderr)
        return 3
    if args.toelating == "mock" and args.mode != "fork":
        print("FOUT: --toelating mock kan alleen met --modus fork (de stock-webclient heeft de plugin niet)", file=sys.stderr)
        return 3
    if args.livetv == "mock" and args.mode != "fork":
        print("FOUT: --livetv mock kan alleen met --modus fork (de stock-webclient heeft de haken niet)", file=sys.stderr)
        return 3
    if args.ondertitels == "mock" and args.mode != "fork":
        print("FOUT: --ondertitels mock kan alleen met --modus fork (de stock-webclient heeft de haak niet)", file=sys.stderr)
        return 3
    if args.toelating and args.url:
        print("FOUT: --toelating vraagt een eigen server (geen --url)", file=sys.stderr)
        return 3
    if args.segments and args.url:
        print("FOUT: --segmenten vraagt een eigen server (geen --url)", file=sys.stderr)
        return 3
    if args.skip and args.url:
        print("FOUT: --overslaan vraagt een eigen server (geen --url)", file=sys.stderr)
        return 3
    if args.playback and (args.url or args.fallback_runs < 1):
        print("FOUT: --afspelen vraagt een eigen server (geen --url) en --terugval-runs ≥ 1", file=sys.stderr)
        return 3
    if args.mode == "fork" and not args.url and not (args.dist / "index.html").is_file():
        print(f"FOUT: {args.dist}/index.html ontbreekt; draai eerst npm run build:production", file=sys.stderr)
        return 3
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    creds = {
        "admin_user": "jl-beheer",
        "admin_password": secrets.token_urlsafe(18),
        "kid_user": "jl-kind",
        "kid_password": secrets.token_urlsafe(18),
    }
    base = args.url or f"http://localhost:{args.port}"
    report = Report(mode=args.mode, base_url=base, image=args.image if not args.url else "extern")
    report.secrets += [creds["admin_password"], creds["kid_password"]]
    if args.mode == "fork" and (args.dist / "index.html").is_file():
        report.facts["dist_index_sha256"] = hashlib.sha256((args.dist / "index.html").read_bytes()).hexdigest()
        report.facts["dist_bestanden"] = sum(1 for p in args.dist.rglob("*") if p.is_file())

    runner = os.environ.get("JLW_PROEFRUNNER")
    container = f"{runner}-server" if runner else f"jlw-web-smoke-{args.mode}-{os.getpid()}"
    work = Path(tempfile.mkdtemp(prefix="jlw-web-smoke-"))
    exit_code = 0
    dirs: ServerDirs | None = None
    try:
        if not args.url:
            try:
                dirs = prepare_dirs(work)
                if args.playback or args.skip or args.segments or args.toelating:
                    import terugval_proef  # noqa: PLC0415 - alleen nodig bij --afspelen

                    film = terugval_proef.make_film(work / "films", args.image, dirs.user)
                    dirs = dataclasses.replace(dirs, films=film.parents[1])
                start_server(args, dirs, container)
            except (RuntimeError, FileNotFoundError) as exc:
                print(f"FOUT: server starten mislukt: {exc}", file=sys.stderr)
                report.add("server starten", False, f"{type(exc).__name__}: {exc}")
                exit_code = 3
        api = Api(base)
        ids = api_phase(api, args, report, creds) if not exit_code else None
        if ids:
            try:
                report.facts["layouts"] = args.layouts
                for layout in args.layouts:
                    ui_phase(base, args, report, creds, ids, layout=layout, api=api)
                if args.playback:
                    playback_part(api, args, report, creds, ids, base)
                if args.skip:
                    skip_part(api, args, report, creds, ids, base)
                if args.segments:
                    segments_part(api, args, report, creds, ids, base)
                if args.toelating:
                    toelating_part(api, args, report, creds, ids, base)
                if args.livetv:
                    livetv_part(api, args, report, creds, ids, base)
                if args.ondertitels:
                    subtitles_part(args, report, creds, ids, base)
            except ImportError:
                print("FOUT: playwright ontbreekt (pip install -r tools/jelly-leon-web/requirements-dev.txt)", file=sys.stderr)
                report.add("browserdeel uitgevoerd", False, "playwright ontbreekt: browserstappen niet uitgevoerd")
                exit_code = 3
            except Exception as exc:  # noqa: BLE001 - elke browserfout is een mislukte stap, nooit een stille pass
                report.add("browserdeel zonder onverwachte fout", False, f"{type(exc).__name__}: {str(exc).splitlines()[0][:300]}")
        if ids and dirs is not None and not args.skip_restart:
            try:
                persistence_phase(api, args, report, creds, ids, dirs, container)
            except RuntimeError as exc:
                report.add("herstart/terugzetten zonder onverwachte fout", False, str(exc)[:300])
        if not report.passed and not args.url:
            logs = docker("logs", "--tail", "60", container, check=False)
            report.facts["serverlog_staart"] = report.redact((logs.stdout + logs.stderr)[-4000:])
    finally:
        if not args.url and not args.keep:
            stop_server(container)
        shutil.rmtree(work, ignore_errors=True)
    result = report.to_json()
    text = json.dumps(result, indent=2, ensure_ascii=False)
    if args.output:
        (args.output / f"web-smoke-{args.mode}.json").write_text(text + "\n", encoding="utf-8")
    print(f"Resultaat {args.mode}: {result['resultaat']} ({result['geslaagd']}/{result['aantal_stappen']} stappen)")
    if exit_code:
        return exit_code
    return 0 if report.passed else 1


if __name__ == "__main__":
    sys.exit(main())
