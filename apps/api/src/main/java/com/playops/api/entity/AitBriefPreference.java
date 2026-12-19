package com.playops.api.entity;

import jakarta.persistence.*;

@Entity
@Table(name = "ait_brief_preferences", uniqueConstraints = @UniqueConstraint(columnNames = {"project_id", "user_id"}))
public class AitBriefPreference {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(name = "project_id", length = 100, nullable = false)
    private String projectId;
    @Column(name = "user_id", nullable = false)
    private Long userId;
    @Column(length = 8, nullable = false)
    private String preference;
    @Column(name = "auto_review", nullable = false)
    private boolean autoReview;

    protected AitBriefPreference() {}
    public AitBriefPreference(String projectId, Long userId, String preference, boolean autoReview) {
        this.projectId = projectId;
        this.userId = userId;
        update(preference, autoReview);
    }
    public void update(String preference, boolean autoReview) {
        this.preference = preference;
        this.autoReview = autoReview;
    }
    public Long getUserId() { return userId; }
    public String getPreference() { return preference; }
    public boolean isAutoReview() { return autoReview; }
}
