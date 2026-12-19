package com.playops.api.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.playops.api.dto.AitBriefDtos.DecisionRequest;
import com.playops.api.dto.AitBriefDtos.View;
import com.playops.api.dto.DefectDtos.Defect;
import com.playops.api.dto.PlanDtos.PlanItem;
import com.playops.api.entity.ProjectRole;
import com.playops.api.entity.AitBriefPreference;
import com.playops.api.repository.AitBriefPreferenceRepository;
import org.springframework.transaction.annotation.Transactional;
import com.playops.api.entity.User;
import com.playops.api.entity.UserRole;
import com.playops.api.exception.ApiException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * AIT Brief: 결함의 실제 실행 · 계획 출처로 근거를 만들어 로컬 Python 어댑터(Deep Agents + LangGraph 승인 대기)에 보낸다.
 * - 어댑터로 가는 글은 정리한 한 줄씩뿐이다: 주소 · 계정 · 토큰 · 긴 비밀값을 지우고 200자로 자른다. 원문 로그는 보내지 않는다.
 * - 분석 · 결정은 PM · 관리자만 (인터셉터가 먼저 막고, 여기서 결정 직전에 역할을 다시 읽는다).
 * - 결정 직전에 결함을 다시 계산해 미해결이고 근거가 같을 때만 승인이 저장된다. 아니면 어댑터가 STALE 로 닫는다.
 * - 자동 수정 · 발송 없음. 승인은 어댑터의 로컬 발신함(SQLite)에 1건으로만 남는다.
 */
@Service
public class AitBriefService {

    private static final Logger log = LoggerFactory.getLogger(AitBriefService.class);
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final Set<String> DECISIONS = Set.of("approve", "reject");
    private static final int MAX_TEXT = 200;
    private static final Duration SHORT = Duration.ofSeconds(10);
    /** 실모델 판단은 호출 두 번(조회 선택 · 최종 판단), 각 120초 제한 */
    private static final Duration LONG = Duration.ofMinutes(5);

    private static final Pattern ANSI = Pattern.compile("\u001B\\[[0-9;]*m");
    private static final Pattern URL = Pattern.compile("(?i)\\b(?:https?|wss?|ftp|file)://\\S+");
    private static final Pattern EMAIL = Pattern.compile("[\\w.+-]+@[\\w-]+(?:\\.[\\w-]+)+");
    private static final Pattern SECRET = Pattern.compile(
            "(?i)\\b(authorization|bearer|token|api[_-]?key|secret|password|passwd|pwd|cookie|session(?:id)?)\\b\\s*[:=]?\\s*(?:bearer\\s+)?\\S+");
    private static final Pattern LONG_TOKEN = Pattern.compile("[A-Za-z0-9+/_=-]{24,}");
    /** 실행마다 달라지는 시각 · 대기 시간. HTTP 상태 · 개수 같은 다른 숫자는 근거라서 남긴다 */
    private static final Pattern TIME = Pattern.compile(
            "\\d{4}-\\d{2}-\\d{2}[T ]\\d{2}:\\d{2}(?::\\d{2}(?:[.,]\\d+)?)?(?:Z|[+-]\\d{2}:?\\d{2})?"
                    + "|\\b\\d{1,2}:\\d{2}(?::\\d{2}(?:[.,]\\d+)?)?\\b"
                    + "|\\b\\d+(?:[.,]\\d+)?\\s*(?:ms|s|secs?|seconds?|mins?|minutes?|h|hours?)\\b"
                    + "|\\d+(?:[.,]\\d+)?\\s*(?:밀리초|초|분|시간)");

    private final DefectService defects;
    private final PlanService plans;
    private final ProjectMemberService members;
    private final AitBriefPreferenceRepository settings;
    private final String url;
    private String token;

    @Value("${playops.ait-brief.credential-file:}")
    private String credentialFile = "";

    public static String readCredential(String file) {
        try {
            String value = java.nio.file.Files.readString(java.nio.file.Path.of(file)).strip();
            return value.length() >= 32 ? value : "";
        } catch (java.io.IOException | java.nio.file.InvalidPathException e) {
            return "";
        }
    }

    private String currentToken() {
        return credentialFile.isBlank() ? token : readCredential(credentialFile);
    }
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();

    public AitBriefService(DefectService defects, PlanService plans, ProjectMemberService members,
                           AitBriefPreferenceRepository settings,
                           @Value("${playops.ait-brief.url:}") String url,
                           @Value("${playops.ait-brief.token:}") String token) {
        this.defects = defects;
        this.plans = plans;
        this.members = members;
        this.settings = settings;
        this.url = url == null ? "" : url.replaceAll("/+$", "");
        this.token = token == null ? "" : token;
    }

    /** 어댑터로 보내는 근거 한 건. id 는 실행 번호 (EX-실행) */
    record Evidence(String id, String expected, String check, String assertion, String step, String result, String owner) {}

    private record Built(String requestId, Evidence evidence, List<Evidence> history, boolean fresh) {}

    public record Preferences(String preference, Boolean autoReview) {}

    private AitBriefPreference findPreference(String projectId, User user) {
        return settings.findByProjectIdAndUserId(projectId, user.getId())
                .orElseGet(() -> new AitBriefPreference(projectId, user.getId(), "핵심", false));
    }

    public Preferences preferences(String projectId, User user) {
        requireDecider(projectId, user);
        var row = findPreference(projectId, user);
        return new Preferences(row.getPreference(), row.isAutoReview());
    }

    @Transactional
    public Preferences updatePreferences(String projectId, User user, Preferences input) {
        requireDecider(projectId, user);
        if (input == null || input.autoReview() == null ||
                !("전체".equals(input.preference()) || "핵심".equals(input.preference()))) {
            throw new ApiException(400, "검토 선호와 자동 검토 설정을 확인해 주세요.");
        }
        var row = findPreference(projectId, user);
        row.update(input.preference(), input.autoReview());
        settings.save(row);
        return input;
    }

    boolean enabled() { return !disabled(); }

    public View view(String projectId, String specPath, String grep, User user) {
        Built b = build(projectId, specPath, grep);
        if (disabled()) return new View(b.requestId(), "DISABLED", b.fresh(), false, false, null);
        boolean allowed = canDecide(projectId, user);
        Map<String, Object> query = new java.util.HashMap<>();
        query.put("requestId", b.requestId());
        if (allowed) {
            query.put("pref", findPreference(projectId, user).getPreference());
            query.put("userKey", String.valueOf(user.getId()));
        }
        return toView(b.requestId(), post("/state", query, SHORT), b.fresh(), allowed);
    }

    public View analyze(String projectId, String specPath, String grep, User user) {
        requireEnabled();
        requireDecider(projectId, user);
        Built b = build(projectId, specPath, grep);
        return submit(projectId, b, user, findPreference(projectId, user).getPreference());
    }

    void autoAnalyze(String projectId, Defect defect, Long executionId, User user) {
        requireEnabled();
        requireDecider(projectId, user);
        Built b = build(projectId, defect.specPath(), defect.grep());
        if (!b.fresh() || !("EX-" + executionId).equals(b.evidence().id())) return;
        var preference = findPreference(projectId, user);
        if (preference.isAutoReview()) submit(projectId, b, user, preference.getPreference());
    }

    private View submit(String projectId, Built b, User user, String preference) {
        Map<String, Object> body = Map.of("requestId", b.requestId(), "evidence", b.evidence(), "history", b.history(),
                "pref", preference, "userKey", String.valueOf(user.getId()), "projectId", projectId);
        return toView(b.requestId(), post("/analyze", body, LONG), b.fresh(), true);
    }

    public View decide(String projectId, DecisionRequest req, User user) {
        requireEnabled();
        if (req == null || !DECISIONS.contains(req.decision())) throw new ApiException(400, "결정은 approve 또는 reject 입니다.");
        if (req.requestId() == null || !req.requestId().startsWith(prefix(projectId, req.specPath(), req.grep()) + "-")) {
            throw new ApiException(400, "이 결함의 검토 요청이 아닙니다.");
        }
        requireDecider(projectId, user);
        // 결정 직전에 결함을 다시 계산한다: 후속 성공이나 바뀐 근거면 승인해도 저장하지 않는다
        Built latest = build(projectId, req.specPath(), req.grep());
        boolean current = latest.fresh() && latest.requestId().equals(req.requestId());
        JsonNode res = post("/decide", Map.of("requestId", req.requestId(), "decision", req.decision(),
                "authorized", true, "current", current), SHORT);
        log.info("AIT Brief 결정 project={} request={} decision={} user={} current={} status={}",
                projectId, req.requestId(), req.decision(), user.getId(), current, res.path("status").asText());
        return toView(req.requestId(), res, current, true);
    }

    private Built build(String projectId, String specPath, String grep) {
        Defect d = defects.find(projectId, specPath, grep);
        String expected = plans.get(projectId).items().stream()
                .filter(i -> specPath.equals(i.specPath()) && grep.equals(i.grep()))
                .findFirst().map(PlanItem::expected).map(AitBriefService::sanitize).orElse(null);
        String check = sanitize(String.join(" > ", List.of(d.describePath() == null ? "" : d.describePath(), d.title()))
                .replaceFirst("^ > ", ""));
        List<String> lines = Arrays.stream(ANSI.matcher(d.errorMessage() == null ? "" : d.errorMessage()).replaceAll("").split("\\R"))
                .map(String::strip).filter(s -> !s.isEmpty()).toList();
        String assertion = lines.stream().filter(s -> s.contains("expect(")).findFirst().map(AitBriefService::sanitize).orElse(null);
        String step = sanitize(String.join(" · ", lines.stream().filter(s -> !s.contains("expect(")).limit(2).toList()));
        String owner = sanitize(d.assignee());
        Evidence failure = new Evidence("EX-" + d.lastFailedExecutionId(), expected, check, assertion, blankToNull(step), "실패", owner);
        boolean open = DefectService.OPEN.equals(d.status());
        Evidence evidence = open ? failure
                : new Evidence("EX-" + d.resolvedExecutionId(), expected, check, assertion, failure.step(), "성공", owner);
        // 시간은 관찰(검사 원문 · 실패 단계)에서만 지운다. 계획 기대값 · 검사 설명의 시간은 요구사항이다
        List<String> facts = new ArrayList<>(Arrays.asList(evidence.result(), expected, check,
                withoutTimes(assertion), withoutTimes(evidence.step()), String.valueOf(d.firstFailedExecutionId())));
        return new Built(requestId(projectId, specPath, grep, facts), evidence, open ? List.of() : List.of(failure), open);
    }

    /** 공개 경로로 내보내도 되는 한 줄: 터미널 색 · 주소 · 메일 · 토큰 · 긴 비밀값 제거, 200자 */
    static String sanitize(String raw) {
        if (raw == null) return null;
        String s = ANSI.matcher(raw).replaceAll("");
        s = URL.matcher(s).replaceAll("[URL]");
        s = EMAIL.matcher(s).replaceAll("[EMAIL]");
        s = SECRET.matcher(s).replaceAll("$1 [REDACTED]");
        s = LONG_TOKEN.matcher(s).replaceAll("[REDACTED]");
        s = s.replaceAll("\\s+", " ").strip();
        return s.length() > MAX_TEXT ? s.substring(0, MAX_TEXT) : s;
    }

    /** 결함 키별 접두어 — 다른 프로젝트 · 결함의 요청 ID 로 결정하지 못하게 한다 */
    static String prefix(String projectId, String specPath, String grep) {
        return "ait-" + sha256(projectId + "\n" + specPath + "\n" + grep).substring(0, 16);
    }

    /** 같은 근거면 같은 ID (facts 의 관찰은 시간을 지운 값) → 같은 실패가 반복돼도 카드 · 재촉은 한 번 */
    static String requestId(String projectId, String specPath, String grep, List<String> facts) {
        String joined = String.join("\n", facts.stream().map(f -> f == null ? "" : f).toList());
        return prefix(projectId, specPath, grep) + "-" + sha256(joined).substring(0, 16);
    }

    static String withoutTimes(String s) {
        return s == null ? null : TIME.matcher(s).replaceAll("<time>");
    }

    private View toView(String requestId, JsonNode res, boolean fresh, boolean canDecide) {
        JsonNode card = res.get("card");
        return new View(requestId, res.path("status").asText("NOT_ANALYZED"), fresh, canDecide,
                res.path("saved").asBoolean(false), card == null || card.isNull() ? null : card);
    }

    private JsonNode post(String path, Object body, Duration timeout) {
        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create(url + path)).timeout(timeout)
                    .header("Content-Type", "application/json")
                    .header("X-AIT-Token", currentToken())
                    .POST(HttpRequest.BodyPublishers.ofString(JSON.writeValueAsString(body), StandardCharsets.UTF_8))
                    .build();
            HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            if (res.statusCode() != 200) {
                throw new ApiException(502, "AIT Brief 분석기가 요청을 처리하지 못했어요 (" + res.statusCode() + ").");
            }
            return JSON.readTree(res.body());
        } catch (IOException e) {
            log.warn("AIT Brief 어댑터 연결 실패: {}", e.getClass().getSimpleName());
            throw new ApiException(503, "AIT Brief 분석기에 연결하지 못했어요.");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new ApiException(503, "AIT Brief 분석이 중단됐어요.");
        }
    }

    private boolean disabled() {
        return url.isBlank() || currentToken().isBlank();
    }

    private void requireEnabled() {
        if (disabled()) throw new ApiException(409, "AIT Brief 분석기가 꺼져 있어요.");
    }

    boolean canDecide(String projectId, User user) {
        return user != null && (user.getRole() == UserRole.ADMIN
                || members.roleOf(projectId, user).orElse(null) == ProjectRole.PM);
    }

    private void requireDecider(String projectId, User user) {
        if (!canDecide(projectId, user)) throw new ApiException(403, "PM 또는 관리자만 할 수 있습니다.");
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s;
    }

    private static String sha256(String s) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
