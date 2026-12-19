FROM node:24-alpine
WORKDIR /app
RUN mkdir data && chown node:node data
COPY alerts.js assurance.js catalog.js assistant.js access.js package.json insights.js archive.js server.js status.js sample.js ./
COPY public/ public/
COPY plugins/ plugins/
USER node
EXPOSE 8787 8443
CMD ["node","server.js","--demo","8787","--container"]
