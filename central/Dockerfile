# Build from the project folder:  docker build -f central/Dockerfile -t sovereign-study .
FROM node:24-alpine
WORKDIR /app
COPY servers ./servers
COPY central/*.js ./central/
# Starts as root only to take over the disk, then runs as the owner of this folder (dropRoot in server.js).
RUN mkdir /data && chown node /home/node
ENV NODE_ENV=production DATA_DIR=/data PORT=8787 RUN_AS=/home/node
VOLUME /data
EXPOSE 8787
HEALTHCHECK CMD wget -qO- http://127.0.0.1:8787/health || exit 1
CMD ["node", "--disable-warning=ExperimentalWarning", "central/server.js"]
