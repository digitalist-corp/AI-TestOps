CREATE TABLE ait_brief_preferences (
    id BIGSERIAL PRIMARY KEY,
    project_id VARCHAR(100) NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    preference VARCHAR(8) NOT NULL CHECK (preference IN ('전체', '핵심')),
    auto_review BOOLEAN NOT NULL DEFAULT FALSE,
    UNIQUE (project_id, user_id)
);
