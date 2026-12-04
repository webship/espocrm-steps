#!/usr/bin/env bash
# Build the test site of this pack in a DDEV project, as the Webship Workspace's EspoCRM plugin builds one: EspoCRM
# 10.1.5 from its release archive, checked against the sha256 pinned below before anything is unpacked (the built
# release: vendor/ and the client in it), on a php project (Apache, PHP 8.3) and MariaDB 11.4, installed by EspoCRM's
# own installer actions (site/espocrm-install.php feeds them their answers from a file only its owner reads, removed
# once read: EspoCRM's install command line would take the administrator's password on the command line), then the
# teams, roles and users of the suite and the sample cases (site/espocrm-site.php, with EspoCRM's own application).
# It is what CI runs; on a machine with Docker and DDEV it makes the same site.
#
#   SITE_DIR=<folder>   where the project goes (default: ../espocrm-site beside the pack)
#   COUNTS_ONLY=1       build nothing: print what the site holds, one count a line (a run must leave them as it found them)
#   TIDY_ONLY=1         build nothing: remove for good what a run left ("Webship test …" cases, with their stream)
#
# The site answers at https://espocrmsteps.ddev.site, the address cucumber.js opens by default.
set -euo pipefail

PACK="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SITE_DIR="${SITE_DIR:-${PACK}/../espocrm-site}"
NAME=espocrmsteps
URL="https://${NAME}.ddev.site"
RELEASE=10.1.5
SHA256=51e07fbe89d1ed2a449dfc11256bc07b7fecd4f98548aef7180cdd297e2b7d22
FILES=workspace-espocrm
CODE=espocrm
PASSWORD='dD.123123ddd'

# The site script, with EspoCRM's own application in the web container; what is piped in reaches it.
site() {
  ( cd "${SITE_DIR}" && ddev exec "cd /var/www/html/${CODE} && php /var/www/html/${FILES}/espocrm-site.php $1 /var/www/html/${CODE}" )
}

if [ "${COUNTS_ONLY:-}" = 1 ] ; then
  echo '{}' | site counts | tr -d '\r' | grep '^{' | python3 -c 'import json, sys; [print("%s: %s" % kv) for kv in sorted(json.load(sys.stdin).items())]'
  exit 0
fi
if [ "${TIDY_ONLY:-}" = 1 ] ; then
  echo '{}' | site tidy
  exit 0
fi

mkdir -p "${SITE_DIR}/${FILES}" "${SITE_DIR}/.ddev"
SITE_DIR="$(cd "${SITE_DIR}" && pwd)"
cd "${SITE_DIR}"

if [ ! -f "${CODE}/index.php" ] ; then
  echo "Fetching EspoCRM ${RELEASE} (its release archive, sha256 ${SHA256:0:12}…)."
  for i in 1 2 3 4 5 ; do
    curl -sfL --connect-timeout 30 --speed-limit 1000 --speed-time 60 -o "EspoCRM-${RELEASE}.zip" "https://github.com/espocrm/espocrm/releases/download/${RELEASE}/EspoCRM-${RELEASE}.zip" && break
    [ "${i}" = 5 ] && exit 1
    sleep 5
  done
  echo "${SHA256}  EspoCRM-${RELEASE}.zip" | sha256sum -c --quiet
  python3 -c 'import sys, zipfile; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])' "EspoCRM-${RELEASE}.zip" unpacked
  mv "unpacked/EspoCRM-${RELEASE}" "${CODE}"
  rmdir unpacked
  rm -f "EspoCRM-${RELEASE}.zip"
fi

ddev config --project-type=php --project-name="${NAME}" --docroot="${CODE}" --php-version=8.3 --webserver-type=apache-fpm --database=mariadb:11.4 < /dev/null
cp "${PACK}/site/espocrm-site.php" "${PACK}/site/espocrm-install.php" "${FILES}/"

echo "Starting the project."
ddev start -y < /dev/null

echo "Installing EspoCRM with its own installer."
answers="${FILES}/answers.json"
trap 'rm -f "${SITE_DIR}/${answers}"' EXIT
( umask 077 && python3 - "${PASSWORD}" "${URL}" > "${answers}" <<'PYEOF'
import json, sys
db = {"host-name": "db", "db-name": "db", "db-user-name": "db", "db-user-password": "db", "db-platform": "Mysql"}
print(json.dumps({
  "step1": {"user-lang": "en_US", "license-agree": "1"},
  "setupConfirmation": db,
  "checkPermission": {},
  "saveSettings": dict(db, **{"site-url": sys.argv[2], "default-permissions-user": "www-data", "default-permissions-group": "www-data", "user-lang": "en_US"}),
  "buildDatabase": {},
  "createUser": {"user-name": "webmaster", "user-pass": sys.argv[1]},
  "savePreferences": {"dateFormat": "YYYY-MM-DD", "timeFormat": "HH:mm", "timeZone": "UTC", "weekStart": "1", "defaultCurrency": "USD", "thousandSeparator": ",", "decimalMark": ".", "language": "en_US"},
  "finish": {},
}))
PYEOF
)
for action in step1 setupConfirmation checkPermission saveSettings buildDatabase createUser savePreferences finish ; do
  ddev exec "php /var/www/html/${FILES}/espocrm-install.php /var/www/html/${CODE} /var/www/html/${answers} ${action}" < /dev/null | tr -d '\r' | tail -n 1 | grep -q "^ok ${action}$" \
    || { echo "EspoCRM's installer stopped at ${action}." ; exit 1 ; }
  echo "  ok ${action}"
done
rm -f "${answers}"

# The teams, roles and users of the suite (site/accounts.json, each user given the suite's password), the sample cases.
python3 - "${PASSWORD}" "${PACK}/site/accounts.json" <<'PYEOF' | site accounts
import json, sys
d = json.load(open(sys.argv[2]))
for u in d["users"]:
    u["password"] = sys.argv[1]
print(json.dumps(d))
PYEOF
ddev exec "cd /var/www/html/${CODE} && php command.php clear-cache" < /dev/null > /dev/null
site sample < "${PACK}/site/sample.json"
echo '{}' | site list

echo "The site: ${URL}"
[ -n "${GITHUB_ENV:-}" ] && echo "LAUNCH_URL=${URL}" >> "${GITHUB_ENV}"
exit 0
