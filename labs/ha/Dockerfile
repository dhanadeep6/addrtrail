FROM postgres:17-alpine
RUN apk add --no-cache python3 py3-pip py3-psycopg2 py3-yaml py3-psutil py3-cryptography py3-cffi \
 && python3 -m venv --system-site-packages /opt/patroni \
 && /opt/patroni/bin/pip install --no-cache-dir "patroni[etcd3]==4.0.6"
COPY patroni.yml /etc/patroni.yml
USER postgres
ENTRYPOINT ["/opt/patroni/bin/patroni","/etc/patroni.yml"]
