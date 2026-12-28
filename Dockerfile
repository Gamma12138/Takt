FROM scratch

COPY takt-server /takt-server
COPY --chown=1000:1000 deploy/empty-data /data

USER 1000:1000
EXPOSE 8092

ENV TAKT_ADDR=:8092 \
    TAKT_DATA_DIR=/data \
    TAKT_MAX_BACKUPS=5

HEALTHCHECK --interval=30s --timeout=5s --retries=3 --start-period=5s \
  CMD ["/takt-server", "-healthcheck"]

ENTRYPOINT ["/takt-server"]
