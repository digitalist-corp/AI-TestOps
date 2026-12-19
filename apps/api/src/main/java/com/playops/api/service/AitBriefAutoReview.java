package com.playops.api.service;

import com.playops.api.entity.AiModelProvider;
import com.playops.api.entity.AitBriefPreference;
import com.playops.api.repository.AitBriefPreferenceRepository;
import com.playops.api.repository.UserRepository;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.util.concurrent.*;

@Service
public class AitBriefAutoReview {
    private static final Logger log = LoggerFactory.getLogger(AitBriefAutoReview.class);
    private static final int MAX_CALLS_PER_EXECUTION = 3;
    private final ThreadPoolExecutor executor = new ThreadPoolExecutor(1, 1, 30, TimeUnit.SECONDS,
            new ArrayBlockingQueue<>(12), Thread.ofPlatform().daemon().name("ait-brief-", 0).factory());
    private final AitBriefService brief;
    private final DefectService defects;
    private final AitBriefPreferenceRepository settings;
    private final UserRepository users;
    private final AiProviderSettingsService ai;

    public AitBriefAutoReview(AitBriefService brief, DefectService defects, AitBriefPreferenceRepository settings,
                              UserRepository users, AiProviderSettingsService ai) {
        this.brief = brief;
        this.defects = defects;
        this.settings = settings;
        this.users = users;
        this.ai = ai;
    }

    @PreDestroy
    void stop() { executor.shutdownNow(); }

    // 실행 스레드에 모델 호출이나 대기열 실패가 전파되지 않도록 한다.
    public void enqueue(String projectId, Long executionId) {
        if (!brief.enabled()) return;
        try {
            executor.execute(() -> {
                try {
                    process(projectId, executionId);
                } catch (RuntimeException e) {
                    log.warn("자동 검토 중단 execution={} error={}", executionId, e.getClass().getSimpleName());
                }
            });
        } catch (RejectedExecutionException ex) {
            log.warn("자동 검토 대기열 포화 execution={}", executionId);
        }
    }

    private boolean available() {
        return brief.enabled() && (ai.hasKey(AiModelProvider.CLAUDE) || ai.hasKey(AiModelProvider.GPT));
    }

    void process(String projectId, Long executionId) {
        if (!available()) return;
        var recipients = settings.findByProjectIdAndAutoReviewTrueOrderByUserIdAsc(projectId);
        if (recipients.isEmpty()) return;
        int calls = 0;
        for (var defect : defects.list(projectId, DefectService.OPEN, null, null, null).defects()) {
            if (!executionId.equals(defect.lastFailedExecutionId())) continue;
            for (var recipient : recipients) {
                if (calls >= MAX_CALLS_PER_EXECUTION || !available()) return;
                var user = users.findById(recipient.getUserId()).orElse(null);
                if (user == null || !user.isEnabled() || !brief.canDecide(projectId, user)) continue;
                if (!settings.findByProjectIdAndUserId(projectId, recipient.getUserId())
                        .map(AitBriefPreference::isAutoReview).orElse(false)) continue;
                calls++;
                brief.autoAnalyze(projectId, defect, executionId, user);
            }
        }
    }
}
