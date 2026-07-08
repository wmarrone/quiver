# Pinned SFTPGo release. Rebuild and push to ECR before first ECS deploy.
FROM drakkan/sftpgo:v2.7.4@sha256:fc324c582dcca71d2ef60c4aaa1e30e498db2bf09e0f8ab1c0975d3f09917eaa

USER root

# Health check opens a TCP probe on 2022; bash supports /dev/tcp fallback in entrypoint.
RUN if command -v apk >/dev/null 2>&1; then \
      apk add --no-cache bash python3; \
    elif command -v apt-get >/dev/null 2>&1; then \
      apt-get update && apt-get install -y --no-install-recommends bash python3 && rm -rf /var/lib/apt/lists/*; \
    fi

COPY sftpgo.json /etc/sftpgo/sftpgo.json
COPY entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh

# SFTPGo image default user (varies by tag; root only for package install above).
USER sftpgo

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
