package com.playops.api.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.playops.api.dto.AitBriefDtos.DecisionRequest;
import com.playops.api.dto.AitBriefDtos.View;
import com.playops.api.dto.DefectDtos.Defect;
import com.playops.api.dto.DefectDtos.DefectRun;
import com.playops.api.dto.PlanDtos.PlanItem;
import com.playops.api.dto.PlanDtos.PlanResponse;
import com.playops.api.entity.ProjectRole;
import com.playops.api.entity.User;
import com.playops.api.entity.UserRole;
import com.playops.api.exception.ApiException;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** AIT Brief: 서버가 실제 결함 · 계획에서 근거를 만들고, 결정은 PM · 관리자만, 최신성은 결정 직전에 다시 본다. */
class AitBriefServiceTest {

    private static final ObjectMapper JSON = new ObjectMapper();
    private static final String RAW_ERROR = """
            Error: expect(locator).toBeVisible() failed

            Locator: getByRole('link', { name: '문의하기' }) at https://qa.example.com/a?token=abc123
            Timeout: 5000ms
            Call log: user qa.lead@example.com Authorization: Bearer sk-live-0123456789abcdefghijklmnop""";

    private HttpServer adapter;
    private final List<String> calls = new ArrayList<>();
    private final List<JsonNode> bodies = new ArrayList<>();
    private String reply = "{\"status\":\"PENDING\",\"saved\":false,\"card\":{\"question\":\"q\"}}";

    private final DefectService defects = mock(DefectService.class);
    private final PlanService plans = mock(PlanService.class);
    private final ProjectMemberService members = mock(ProjectMemberService.class);
    private final User pm = user(1L, UserRole.PM);
    private final User member = user(2L, UserRole.USER);
    private final User admin = user(3L, UserRole.ADMIN);

    @BeforeEach
    void setUp() throws Exception {
        adapter = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        adapter.createContext("/", ex -> {
            calls.add(ex.getRequestURI().getPath() + " " + ex.getRequestHeaders().getFirst("X-AIT-Token"));
            bodies.add(JSON.readTree(ex.getRequestBody()));
            byte[] out = reply.getBytes(StandardCharsets.UTF_8);
            ex.sendResponseHeaders(200, out.length);
            ex.getResponseBody().write(out);
            ex.close();
        });
        adapter.start();
        when(members.roleOf(eq("p1"), eq(pm))).thenReturn(Optional.of(ProjectRole.PM));
        when(members.roleOf(eq("p1"), eq(member))).thenReturn(Optional.of(ProjectRole.MEMBER));
        when(members.roleOf(eq("p1"), eq(admin))).thenReturn(Optional.empty());
        when(plans.get("p1")).thenReturn(new PlanResponse(List.of(item("계획 표 첫 행이 보인다")), null));
        openDefect();
    }

    @AfterEach
    void tearDown() {
        adapter.stop(0);
    }

    private AitBriefService service() {
        return new AitBriefService(defects, plans, members, mock(com.playops.api.repository.AitBriefPreferenceRepository.class), "http://127.0.0.1:" + adapter.getAddress().getPort(), "test-token-123456");
    }

    private void openDefect() {
        when(defects.find("p1", "tests/demo.spec.ts", "문의하기")).thenReturn(defect("OPEN", RAW_ERROR, null));
    }

    @Test
    void sanitizeKeepsTheShapeButDropsUrlsAccountsAndSecrets() {
        String s = AitBriefService.sanitize(RAW_ERROR);
        assertThat(s).doesNotContain("https://", "token=", "abc123", "qa.lead@example.com", "sk-live", "0123456789abcdef");
        assertThat(s).contains("getByRole", "[URL]", "[EMAIL]", "[REDACTED]");
        assertThat(AitBriefService.sanitize("가".repeat(500))).hasSize(200);
        assertThat(AitBriefService.sanitize(null)).isNull();
    }

    @Test
    void requestIdIsScopedToTheDefect() {
        String a = AitBriefService.requestId("p1", "s", "g", List.of("실패", "계획", "검사"));
        assertThat(AitBriefService.requestId("p1", "s", "g", List.of("실패", "새 계획", "검사"))).isNotEqualTo(a);
        assertThat(a).startsWith(AitBriefService.prefix("p1", "s", "g"));
        assertThat(AitBriefService.prefix("p2", "s", "g")).isNotEqualTo(AitBriefService.prefix("p1", "s", "g"));
    }

    private static final String COUNT_ERROR = """
            Error: expect(locator).toHaveCount(2) failed
            Timeout 5000ms exceeded while waiting · HTTP 404 at 2026-12-15T03:00:12.345Z""";

    /** 실제 근거 조립 경로(결함 · 계획 → 어댑터 /state)로 만든 요청 ID */
    private String requestIdFor(String expected, String error) {
        when(plans.get("p1")).thenReturn(new PlanResponse(List.of(item(expected)), null));
        when(defects.find("p1", "tests/demo.spec.ts", "문의하기")).thenReturn(defect("OPEN", error, null));
        return currentRequestId();
    }

    @Test
    void onlyTimesInObservationsAreNormalized() {
        String base = requestIdFor("계획 표 행 2개", COUNT_ERROR);
        // 같은 실패가 다른 시각 · 다른 대기 시간으로 반복되면 같은 카드
        assertThat(requestIdFor("계획 표 행 2개", COUNT_ERROR.replace("5000ms", "5123ms")
                .replace("2026-12-15T03:00:12.345Z", "2026-12-16T03:00:09Z"))).isEqualTo(base);
        assertThat(requestIdFor("계획 표 행 2개", COUNT_ERROR.replace("5000ms", "7.5 s"))).isEqualTo(base);
        // HTTP 상태 · 개수 · 기대값의 숫자는 근거다
        assertThat(requestIdFor("계획 표 행 2개", COUNT_ERROR.replace("HTTP 404", "HTTP 500"))).isNotEqualTo(base);
        assertThat(requestIdFor("계획 표 행 2개", COUNT_ERROR.replace("toHaveCount(2)", "toHaveCount(3)"))).isNotEqualTo(base);
        assertThat(requestIdFor("계획 표 행 3개", COUNT_ERROR)).isNotEqualTo(base);
        // 계획 기대값 안의 시간은 요구사항이라 지우지 않는다
        assertThat(requestIdFor("5초 안에 보인다", COUNT_ERROR)).isNotEqualTo(requestIdFor("3초 안에 보인다", COUNT_ERROR));
    }

    @Test
    void numberChangeMakesTheCardStaleButATimeChangeDoesNot() {
        String rid = requestIdFor("계획 표 행 2개", COUNT_ERROR);
        when(defects.find("p1", "tests/demo.spec.ts", "문의하기"))
                .thenReturn(defect("OPEN", COUNT_ERROR.replace("5000ms", "6000ms"), null));
        service().decide("p1", new DecisionRequest("tests/demo.spec.ts", "문의하기", rid, "approve"), pm);
        assertThat(bodies.get(bodies.size() - 1).get("current").asBoolean()).isTrue();

        when(defects.find("p1", "tests/demo.spec.ts", "문의하기"))
                .thenReturn(defect("OPEN", COUNT_ERROR.replace("HTTP 404", "HTTP 500"), null));
        service().decide("p1", new DecisionRequest("tests/demo.spec.ts", "문의하기", rid, "approve"), pm);
        assertThat(bodies.get(bodies.size() - 1).get("current").asBoolean()).isFalse();
    }

    @Test
    void evidenceSentToTheModelKeepsTheRealNumbers() {
        requestIdFor("계획 표 행 2개", COUNT_ERROR);
        service().analyze("p1", "tests/demo.spec.ts", "문의하기", pm);
        JsonNode e = bodies.get(bodies.size() - 1).get("evidence");
        assertThat(e.get("step").asText()).contains("5000ms", "HTTP 404");
        assertThat(e.get("assertion").asText()).contains("toHaveCount(2)");
    }

    @Test
    void disabledWithoutAdapterAndNeverCalls() {
        AitBriefService off = new AitBriefService(defects, plans, members, mock(com.playops.api.repository.AitBriefPreferenceRepository.class), "", "");
        assertThat(off.view("p1", "tests/demo.spec.ts", "문의하기", pm).status()).isEqualTo("DISABLED");
        assertThatThrownBy(() -> off.analyze("p1", "tests/demo.spec.ts", "문의하기", pm))
                .isInstanceOf(ApiException.class).extracting("status").isEqualTo(409);
        assertThat(calls).isEmpty();
    }

    @Test
    void analyzeSendsOnlySanitizedEvidenceFromRealSources() {
        View v = service().analyze("p1", "tests/demo.spec.ts", "문의하기", pm);

        assertThat(v.status()).isEqualTo("PENDING");
        assertThat(v.canDecide()).isTrue();
        assertThat(v.fresh()).isTrue();
        assertThat(calls).containsExactly("/analyze test-token-123456");
        JsonNode body = bodies.get(0);
        JsonNode e = body.get("evidence");
        assertThat(e.get("id").asText()).isEqualTo("EX-12");
        assertThat(e.get("expected").asText()).isEqualTo("계획 표 첫 행이 보인다");
        assertThat(e.get("check").asText()).isEqualTo("시연 확인 > 문의하기 링크가 보인다");
        assertThat(e.get("assertion").asText()).isEqualTo("Error: expect(locator).toBeVisible() failed");
        assertThat(e.get("result").asText()).isEqualTo("실패");
        assertThat(body.get("history")).isEmpty();
        assertThat(body.get("requestId").asText()).startsWith(AitBriefService.prefix("p1", "tests/demo.spec.ts", "문의하기"));
        assertThat(body.toString()).doesNotContain("https://", "abc123", "qa.lead@example.com", "sk-live");
    }

    @Test
    void planWithoutExpectedSendsNullSoTheAgentDefers() {
        when(plans.get("p1")).thenReturn(new PlanResponse(List.of(item(null)), null));
        service().analyze("p1", "tests/demo.spec.ts", "문의하기", pm);
        assertThat(bodies.get(0).at("/evidence/expected").isNull()).isTrue();
    }

    @Test
    void resolvedDefectIsSentAsFollowUpSuccessWithTheFailureAsHistory() {
        when(defects.find("p1", "tests/demo.spec.ts", "문의하기")).thenReturn(defect("RESOLVED", RAW_ERROR, 13L));
        View v = service().analyze("p1", "tests/demo.spec.ts", "문의하기", admin);
        JsonNode body = bodies.get(0);
        assertThat(body.at("/evidence/result").asText()).isEqualTo("성공");
        assertThat(body.at("/evidence/id").asText()).isEqualTo("EX-13");
        assertThat(body.at("/history/0/id").asText()).isEqualTo("EX-12");
        assertThat(v.fresh()).isFalse();
    }

    @Test
    void membersCannotAnalyzeOrDecide() {
        assertThatThrownBy(() -> service().analyze("p1", "tests/demo.spec.ts", "문의하기", member))
                .isInstanceOf(ApiException.class).extracting("status").isEqualTo(403);
        assertThat(service().view("p1", "tests/demo.spec.ts", "문의하기", member).canDecide()).isFalse();
        assertThat(bodies.get(bodies.size()-1).has("userKey")).isFalse();
        String rid = currentRequestId();
        assertThatThrownBy(() -> service().decide("p1", new DecisionRequest("tests/demo.spec.ts", "문의하기", rid, "approve"), member))
                .isInstanceOf(ApiException.class).extracting("status").isEqualTo(403);
        assertThat(calls).allMatch(c -> c.startsWith("/state"));
    }

    @Test
    void approveOnLatestOpenEvidenceIsCurrent() {
        String rid = currentRequestId();
        reply = "{\"status\":\"APPROVED\",\"saved\":true,\"savedNow\":true,\"card\":{}}";
        View v = service().decide("p1", new DecisionRequest("tests/demo.spec.ts", "문의하기", rid, "approve"), pm);
        assertThat(v.status()).isEqualTo("APPROVED");
        JsonNode body = bodies.get(bodies.size() - 1);
        assertThat(body.get("authorized").asBoolean()).isTrue();
        assertThat(body.get("current").asBoolean()).isTrue();
        assertThat(body.get("decision").asText()).isEqualTo("approve");
    }

    @Test
    void followUpSuccessBeforeApprovalIsNotCurrent() {
        String rid = currentRequestId();
        when(defects.find("p1", "tests/demo.spec.ts", "문의하기")).thenReturn(defect("RESOLVED", RAW_ERROR, 13L));
        service().decide("p1", new DecisionRequest("tests/demo.spec.ts", "문의하기", rid, "approve"), pm);
        assertThat(bodies.get(bodies.size() - 1).get("current").asBoolean()).isFalse();
    }

    @Test
    void changedEvidenceMakesTheOldCardNotCurrent() {
        String rid = currentRequestId();
        when(plans.get("p1")).thenReturn(new PlanResponse(List.of(item("바뀐 기대값")), null));
        service().decide("p1", new DecisionRequest("tests/demo.spec.ts", "문의하기", rid, "approve"), pm);
        assertThat(bodies.get(bodies.size() - 1).get("current").asBoolean()).isFalse();
    }

    @Test
    void requestIdFromAnotherDefectIsRefusedWithoutCallingTheAdapter() {
        String other = AitBriefService.prefix("p2", "tests/demo.spec.ts", "문의하기") + "-0123456789abcdef";
        assertThatThrownBy(() -> service().decide("p1", new DecisionRequest("tests/demo.spec.ts", "문의하기", other, "approve"), pm))
                .isInstanceOf(ApiException.class).extracting("status").isEqualTo(400);
        assertThatThrownBy(() -> service().decide("p1", new DecisionRequest("tests/demo.spec.ts", "문의하기", currentRequestId(), "ship"), pm))
                .isInstanceOf(ApiException.class).extracting("status").isEqualTo(400);
        assertThat(calls).noneMatch(c -> c.startsWith("/decide"));
    }

    @Test
    void adapterDownIsServiceUnavailable() {
        AitBriefService down = new AitBriefService(defects, plans, members, mock(com.playops.api.repository.AitBriefPreferenceRepository.class), "http://127.0.0.1:9", "test-token-123456");
        assertThatThrownBy(() -> down.analyze("p1", "tests/demo.spec.ts", "문의하기", pm))
                .isInstanceOf(ApiException.class).extracting("status").isEqualTo(503);
    }

    // ── fixtures ──

    private String currentRequestId() {
        calls.clear();
        service().view("p1", "tests/demo.spec.ts", "문의하기", pm);
        return bodies.get(bodies.size() - 1).get("requestId").asText();
    }

    private static User user(Long id, UserRole role) {
        User u = mock(User.class);
        when(u.getId()).thenReturn(id);
        when(u.getRole()).thenReturn(role);
        return u;
    }

    private static PlanItem item(String expected) {
        return new PlanItem("tests/demo.spec.ts", "문의하기", "문의하기 링크가 보인다", "시연 확인", 11, true, true, 1, "게스트", 2L,
                null, "HIGH", "FAILED", null, null, null, "OPEN", 3, null, null,
                9L, "WRITTEN", null, expected, null, null);
    }

    private static Defect defect(String status, String error, Long resolvedId) {
        return defect(status, error, resolvedId, 11L);
    }

    @Test
    void recurrenceAfterPassNeedsFreshDecision() {
        String old = requestIdFor("계획 표 행 2개", COUNT_ERROR);
        when(defects.find("p1", "tests/demo.spec.ts", "문의하기")).thenReturn(defect("OPEN", COUNT_ERROR, null, 21L));
        assertThat(currentRequestId()).isNotEqualTo(old);
    }

    private static Defect defect(String status, String error, Long resolvedId, long first) {
        Instant t = Instant.parse("2026-12-15T00:00:00Z");
        List<DefectRun> runs = new ArrayList<>(List.of(new DefectRun(first, "FAILED", t, null), new DefectRun(first + 1, "FAILED", t, null)));
        if (resolvedId != null) runs.add(new DefectRun(resolvedId, "PASSED", t, null));
        return new Defect("tests/demo.spec.ts", "문의하기", "문의하기 링크가 보인다", "시연 확인", status, "게스트", 2L, 2,
                first, t, resolvedId != null ? resolvedId : first + 1, t, resolvedId, resolvedId == null ? null : t,
                error, List.of(), runs, "UNKNOWN");
    }
}
