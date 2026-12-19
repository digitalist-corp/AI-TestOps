package com.playops.api.service;

import com.playops.api.dto.DefectDtos.Defect;
import com.playops.api.dto.DefectDtos.DefectResponse;
import com.playops.api.entity.*;
import com.playops.api.repository.*;
import org.junit.jupiter.api.Test;
import java.util.List;
import java.util.Optional;
import static org.mockito.Mockito.*;

class AitBriefAutoReviewTest {
    final AitBriefService brief = mock(AitBriefService.class);
    final DefectService defects = mock(DefectService.class);
    final AitBriefPreferenceRepository settings = mock(AitBriefPreferenceRepository.class);
    final UserRepository users = mock(UserRepository.class);
    final AiProviderSettingsService ai = mock(AiProviderSettingsService.class);
    final AitBriefAutoReview worker = new AitBriefAutoReview(brief, defects, settings, users, ai);
    final User pm = mock(User.class);
    final AitBriefPreference optIn = new AitBriefPreference("p", 1L, "전체", true);

    @Test void checksAiOptInPermissionAndLatestExecution() {
        when(brief.enabled()).thenReturn(true);
        worker.process("p", 2L);
        verifyNoInteractions(settings, defects);
        when(ai.getDefaultProvider()).thenReturn(AiModelProvider.GPT);
        when(ai.hasKey(AiModelProvider.GPT)).thenReturn(true);
        worker.process("p", 2L);
        verifyNoInteractions(defects);
        when(settings.findByProjectIdAndAutoReviewTrueOrderByUserIdAsc("p")).thenReturn(List.of(optIn));
        when(settings.findByProjectIdAndUserId("p", 1L)).thenReturn(Optional.of(optIn));
        when(users.findById(1L)).thenReturn(Optional.of(pm));
        when(pm.isEnabled()).thenReturn(true);
        Defect old = mock(Defect.class), current = mock(Defect.class);
        when(old.lastFailedExecutionId()).thenReturn(1L);
        when(current.lastFailedExecutionId()).thenReturn(2L);
        when(defects.list("p", "OPEN", null, null, null)).thenReturn(
                new DefectResponse(List.of(old, current), 2, 0));
        worker.process("p", 2L);
        verify(brief, never()).autoAnalyze(any(), any(), any(), any());
        when(brief.canDecide("p", pm)).thenReturn(true);
        worker.process("p", 2L);
        verify(brief).autoAnalyze("p", current, 2L, pm);
        verify(brief, never()).autoAnalyze("p", old, 2L, pm);
        when(pm.isEnabled()).thenReturn(false);
        worker.process("p", 2L);
        verify(brief, times(1)).autoAnalyze(any(), any(), any(), any());
    }
}
