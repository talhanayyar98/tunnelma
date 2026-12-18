// Runs once, when MongoDB starts with an empty data volume (docker-entrypoint-initdb.d), as the
// admin user: creates the user the API logs in as, who may read and write the tunnelma database
// and nothing else.
const password = require('fs').readFileSync('/run/secrets/mongo_app_password', 'utf8').trim();

db.getSiblingDB('tunnelma').createUser({
  user: 'tunnelma',
  pwd: password,
  roles: [{ role: 'readWrite', db: 'tunnelma' }],
});
