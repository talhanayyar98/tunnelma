#!/usr/bin/env bash
# Prepares a server to run Tunnelma: writes deploy/.env and creates the secrets.
#
#   sudo deploy/setup.sh                              asks for the settings
#   sudo deploy/setup.sh --host tunnelma.uni.fi --tls auto --email you@uni.fi
#   sudo deploy/setup.sh --host tunnelma.uni.fi --tls files --cert cert.pem --key key.pem
#   deploy/setup.sh --host localhost --tls internal   a test machine (browsers will warn)
#
# Safe to run again: existing secrets and settings are kept, never replaced. Then start it with
#   docker compose -f deploy/compose.yml up -d --build
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
secrets="$here/secrets"
env_file="$here/.env"

# The users the containers run as: node in the API image, mongodb in MongoDB's.
API_UID=1000
MONGO_UID=999

host=''
tls=''
email=''
cert=''
key=''

usage() {
  sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'
  exit "${1:-0}"
}

fail() {
  echo "setup: $*" >&2
  exit 1
}

while [ $# -gt 0 ]; do
  case "$1" in
    --host) host="${2:-}"; shift 2 ;;
    --tls) tls="${2:-}"; shift 2 ;;
    --email) email="${2:-}"; shift 2 ;;
    --cert) cert="${2:-}"; shift 2 ;;
    --key) key="${2:-}"; shift 2 ;;
    -h | --help) usage 0 ;;
    *) echo "setup: unknown option $1" >&2; usage 1 ;;
  esac
done

ask() { # ask <variable> <question>
  local answer
  read -r -p "$2 " answer
  printf -v "$1" '%s' "$answer"
}

random_secret() {
  # 32 random bytes as hex: safe inside a MongoDB address without escaping.
  od -An -N32 -tx1 /dev/urandom | tr -d ' \n'
}

# ----- Checks -----
command -v docker >/dev/null || fail 'Docker is not installed (https://docs.docker.com/engine/install/).'
docker compose version >/dev/null 2>&1 || fail 'Docker Compose v2 is needed (the "docker compose" command).'
owners=true
if [ "$(id -u)" != 0 ]; then
  if [ "$(uname -s)" = Linux ]; then
    fail 'run with sudo: the secret files are handed to the users the containers run as.'
  fi
  # Docker Desktop (macOS, Windows) ignores file owners in mounts; fine for a test machine.
  owners=false
fi

# ----- Settings (deploy/.env) -----
if [ -f "$env_file" ]; then
  echo "Keeping $env_file. Edit it to change the settings."
else
  [ -n "$host" ] || ask host 'The server name people will open, such as tunnelma.uni.fi:'
  [ -n "$host" ] || fail 'a server name is needed.'
  if [ -z "$tls" ]; then
    echo 'Certificates:'
    echo '  auto      from Let'"'"'s Encrypt; the name must point to this server and ports 80 and 443 be open'
    echo '  files     your own certificate and key, such as the university'"'"'s'
    echo '  internal  a test certificate that browsers will warn about'
    ask tls 'Which one (auto, files or internal)?'
  fi
  case "$tls" in
    auto)
      [ -n "$email" ] || ask email 'Email address for certificate notices:'
      [ -n "$email" ] || fail 'an email address is needed for automatic certificates.'
      tls_value="$email"
      ;;
    files)
      [ -n "$cert" ] || ask cert 'Certificate file (with the chain), such as fullchain.pem:'
      [ -n "$key" ] || ask key 'Private key file, such as privkey.pem:'
      [ -f "$cert" ] || fail "no certificate at $cert."
      [ -f "$key" ] || fail "no key at $key."
      mkdir -p "$here/certs"
      cp "$cert" "$here/certs/fullchain.pem"
      cp "$key" "$here/certs/privkey.pem"
      chmod 600 "$here/certs/privkey.pem"
      tls_value='/certs/fullchain.pem /certs/privkey.pem'
      ;;
    internal) tls_value='internal' ;;
    *) fail "--tls must be auto, files or internal, not '$tls'." ;;
  esac
  umask 077
  cat >"$env_file" <<EOF
# Written by deploy/setup.sh on $(date -u +%Y-%m-%d). After changing a value, run
#   docker compose -f deploy/compose.yml up -d
# again. Every setting is described in deploy/env.example.
TUNNELMA_HOST=$host
TUNNELMA_TLS="$tls_value"
EOF
  echo "Wrote $env_file."
fi

# ----- Secrets (deploy/secrets/) -----
umask 077
mkdir -p "$secrets"
chmod 700 "$secrets"

# write_secret <name> <owner uid> <value>: only if the file does not exist yet.
write_secret() {
  local file="$secrets/$1"
  if [ -e "$file" ]; then
    echo "Keeping secrets/$1."
  else
    printf '%s\n' "$3" >"$file"
    echo "Created secrets/$1."
  fi
  chmod 400 "$file"
  if $owners; then chown "$2" "$file"; fi
}

if [ -e "$secrets/mongo_app_password" ]; then
  app_password="$(cat "$secrets/mongo_app_password")"
else
  app_password="$(random_secret)"
fi
write_secret mongo_root_password "$MONGO_UID" "$(random_secret)"
write_secret mongo_app_password "$MONGO_UID" "$app_password"
write_secret mongodb_uri "$API_UID" \
  "mongodb://tunnelma:${app_password}@mongo:27017/tunnelma?authSource=tunnelma"
# Language model keys: empty means not configured. Put a key in the file to turn a provider on.
write_secret gemini_api_key "$API_UID" ''
write_secret openai_compat_api_key "$API_UID" ''

cat <<EOF

Ready. From the repository folder, start Tunnelma with
  docker compose -f deploy/compose.yml up -d --build
and create the first admin account (its password is shown once):
  docker compose -f deploy/compose.yml exec api node dist/create-researcher.cjs \\
    --email you@uni.fi --name "Your name" --role admin
EOF
