FROM python:3.12-slim
WORKDIR /service
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && mkdir /auth /data && chown 1000:1000 /auth /data
COPY *.py ./
USER 1000:1000
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
CMD ["python","container_entry.py","--live","--db","/data/brief.sqlite"]
