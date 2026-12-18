package com.playops.api.dto;

import com.fasterxml.jackson.databind.JsonNode;

/** AIT Brief 근거 검토 (결함 펼침). 판단은 로컬 Python 어댑터(Deep Agents)가, 결정 권한 · 최신성은 서버가 본다. */
public final class AitBriefDtos {

    private AitBriefDtos() {}

    public record Key(String specPath, String grep) {}

    /** decision: approve | reject. requestId 는 화면이 받은 카드의 것 */
    public record DecisionRequest(String specPath, String grep, String requestId, String decision) {}

    /**
     * status: DISABLED(어댑터 미연결) · NOT_ANALYZED · PENDING(PM 결정 대기) · APPROVED(로컬 발신함 1건) · REJECTED ·
     * CANCELLED · EXPIRED · STALE(승인했지만 최신 결과가 바뀌어 저장 안 함) · BUNDLED · SILENT · DEFERRED(근거 부족 · 모델 오류) · CORRECTED(후속 성공).
     * fresh: 결함이 아직 미해결이고 카드가 지금 근거와 같다. canDecide: 이 사용자가 PM · 관리자다.
     * card: 어댑터가 만든 카드 그대로 (관찰 · 근거 ID · 불확실성 · 질문 · 모델). 모델이 "모의"면 모의 판단.
     */
    public record View(String requestId, String status, boolean fresh, boolean canDecide, boolean saved, JsonNode card) {}
}
