ARG BUILD_FROM=python:3.12-alpine
FROM ${BUILD_FROM}

RUN apk add --no-cache tzdata
ENV PYTHONUNBUFFERED=1
WORKDIR /app
COPY server.py demo.py /app/
COPY www /app/www
COPY run.sh /run.sh
RUN chmod a+x /run.sh

CMD [ "/run.sh" ]
