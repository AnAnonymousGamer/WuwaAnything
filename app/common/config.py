from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[2]
USERNAME = re.compile(r'^[A-Za-z0-9_-]{1,64}$')
UID = re.compile(r'^[0-9]{9}$')
TOKEN = re.compile(r'^[a-f0-9]{64}$')
COOKIE = 'wuwa_auth'
UID_COOKIE = 'wuwa_uid'
CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
