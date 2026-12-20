FROM node:24-alpine
WORKDIR /app
RUN mkdir data && chown node:node data
COPY alerts.js assurance.js catalog.js assistant.js access.js package.json insights.js archive.js server.js status.js sample.js ./
COPY public/ public/
COPY plugins/ plugins/
COPY integrations/*.js integrations/package*.json integrations/
ARG WITH_INTEGRATIONS=false
RUN if [ "$WITH_INTEGRATIONS" = "true" ]; then npm ci --prefix integrations --ignore-scripts --no-fund --no-audit; fi
COPY configure.js configuration.js ./
COPY scripts/pilot-load.js scripts/
USER node
EXPOSE 8787 8443
CMD ["node","server.js","--demo","8787","--container"]
