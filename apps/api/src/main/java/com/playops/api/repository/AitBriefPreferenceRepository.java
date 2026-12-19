package com.playops.api.repository;

import com.playops.api.entity.AitBriefPreference;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;
import java.util.Optional;

public interface AitBriefPreferenceRepository extends JpaRepository<AitBriefPreference, Long> {
    Optional<AitBriefPreference> findByProjectIdAndUserId(String projectId, Long userId);
    List<AitBriefPreference> findByProjectIdAndAutoReviewTrueOrderByUserIdAsc(String projectId);
}
