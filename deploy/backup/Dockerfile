# MongoDB's own tools (mongodump, mongorestore) plus age, which encrypts the backups.
FROM mongo:8.3
RUN apt-get update \
  && apt-get install -y --no-install-recommends age \
  && rm -rf /var/lib/apt/lists/*
COPY backup.sh /usr/local/bin/backup.sh
ENTRYPOINT ["backup.sh"]
CMD ["schedule"]
