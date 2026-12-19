package com.playops.api.config;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

/**
 * AIT Brief 를 실제 앱(인터셉터 · 컨트롤러 · H2 · 시연 시더)으로 확인한다. 어댑터만 JDK HTTP 서버로 대신한다.
 * 시연 프로젝트 example.com 의 실패 케이스(시연 정기 실행 기록)가 결함이다. guest = 팀원, demo-pm = PM.
 */
@SpringBootTest(properties = {
        "spring.flyway.enabled=false",
        "spring.datasource.url=jdbc:h2:mem:aitbrief;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
        "spring.datasource.driver-class-name=org.h2.Driver",
        "spring.datasource.username=sa",
        "spring.datasource.password=",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "spring.jpa.database-platform=org.hibernate.dialect.H2Dialect",
        "playops.docker-enabled=false",
        "playops.projects-root=build/tmp/aitbrief-projects",
        "playops.storage-root=build/tmp/aitbrief-storage",
        "LOGIN_USERNAME=admin",
        "LOGIN_PASSWORD=admin-test-pass-1",
        "DEMO_PM_USERNAME=demo-pm",
        "DEMO_PM_PASSWORD=demo-pm-test-pass-1",
        "DEMO_SEED_SCHEDULE_HISTORY=true",
        "playops.ait-brief.token=integration-token-1"
})
@AutoConfigureMockMvc
class AitBriefIntegrationTest {

    private static final ObjectMapper JSON = new ObjectMapper();
    private static final List<JsonNode> SENT = new CopyOnWriteArrayList<>();
    private static final HttpServer ADAPTER = start();

    private static HttpServer start() {
        try {
            HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
            server.createContext("/", ex -> {
                JsonNode body = JSON.readTree(ex.getRequestBody());
                SENT.add(JSON.createObjectNode().put("path", ex.getRequestURI().getPath())
                        .put("token", ex.getRequestHeaders().getFirst("X-AIT-Token")).set("body", body));
                String status = switch (ex.getRequestURI().getPath()) {
                    case "/analyze" -> "PENDING";
                    case "/decide" -> body.path("current").asBoolean() ? "APPROVED" : "STALE";
                    default -> "NOT_ANALYZED";
                };
                byte[] out = ("{\"status\":\"" + status + "\",\"saved\":" + status.equals("APPROVED") + ",\"card\":null}")
                        .getBytes(StandardCharsets.UTF_8);
                ex.sendResponseHeaders(200, out.length);
                ex.getResponseBody().write(out);
                ex.close();
            });
            server.start();
            return server;
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    @DynamicPropertySource
    static void adapter(DynamicPropertyRegistry registry) {
        registry.add("playops.ait-brief.url", () -> "http://127.0.0.1:" + ADAPTER.getAddress().getPort());
    }

    @AfterAll
    static void stop() {
        ADAPTER.stop(0);
    }

    @Autowired
    MockMvc mvc;

    private JsonNode call(MockHttpServletRequestBuilder req, String token, int expect) throws Exception {
        if (token != null) req.header("Authorization", "Bearer " + token);
        var res = mvc.perform(req.contentType(MediaType.APPLICATION_JSON)).andReturn().getResponse();
        String body = res.getContentAsString(StandardCharsets.UTF_8);
        assertThat(res.getStatus()).as(body).isEqualTo(expect);
        return body.isBlank() ? null : JSON.readTree(body);
    }

    private String login(String user, String password) throws Exception {
        return call(post("/api/auth/login").content("{\"username\":\"" + user + "\",\"password\":\"" + password + "\"}"), null, 200)
                .get("token").asText();
    }

    @Test
    void pmDecidesOnRealDefectEvidenceAndMembersOnlyRead() throws Exception {
        String pm = login("demo-pm", "demo-pm-test-pass-1");
        String guest = call(post("/api/auth/guest"), null, 200).get("token").asText();
        String prefs = "/api/projects/example.com/defects/brief/preferences";
        call(get(prefs), guest, 403);
        call(post(prefs).content("{}"), guest, 403);
        assertThat(call(get(prefs), pm, 200).path("autoReview").asBoolean(true)).isFalse();
        call(post(prefs).content("{\"preference\":\"invalid\",\"autoReview\":true}"), pm, 400);
        call(post(prefs).content("{\"preference\":\"전체\",\"autoReview\":true}"), pm, 200);
        JsonNode settings = call(get(prefs), pm, 200);
        assertThat(settings.path("preference").asText()).isEqualTo("전체");
        assertThat(settings.path("autoReview").asBoolean()).isTrue();
        JsonNode defect = null;
        for (JsonNode d : call(get("/api/projects/example.com/defects?status=OPEN"), pm, 200).get("defects")) {
            if (d.get("title").asText().equals(DemoDataSeeder.FAILING)) defect = d;
        }
        assertThat(defect).as("시연 실패 케이스가 미해결 결함이어야 한다").isNotNull();
        String key = "{\"specPath\":\"" + defect.get("specPath").asText() + "\",\"grep\":\"" + defect.get("grep").asText() + "\"";
        String query = "specPath=" + defect.get("specPath").asText() + "&grep=" + defect.get("grep").asText();

        JsonNode seen = call(get("/api/projects/example.com/defects/brief?" + query), guest, 200);
        assertThat(seen.get("status").asText()).isEqualTo("NOT_ANALYZED");
        assertThat(seen.get("canDecide").asBoolean()).isFalse();
        call(post("/api/projects/example.com/defects/brief").content(key + "}"), guest, 403);

        SENT.clear();
        JsonNode analyzed = call(post("/api/projects/example.com/defects/brief").content(key + "}"), pm, 200);
        assertThat(analyzed.get("status").asText()).isEqualTo("PENDING");
        JsonNode sent = SENT.get(0);
        assertThat(sent.at("/body/pref").asText()).isEqualTo("전체");
        assertThat(sent.at("/body/userKey").asText()).isNotBlank();
        assertThat(analyzed.get("requestId")).isEqualTo(seen.get("requestId"));
        assertThat(sent.get("token").asText()).isEqualTo("integration-token-1");
        assertThat(sent.at("/body/evidence/check").asText()).contains(DemoDataSeeder.FAILING);
        assertThat(sent.at("/body/evidence/assertion").asText()).isEqualTo("Error: expect(locator).toBeVisible() failed");
        assertThat(sent.at("/body/evidence/result").asText()).isEqualTo("실패");
        assertThat(sent.at("/body/evidence/id").asText()).isEqualTo("EX-" + defect.get("lastExecutionId").asText());

        String rid = analyzed.get("requestId").asText();
        String decision = key + ",\"requestId\":\"" + rid + "\",\"decision\":\"approve\"}";
        call(post("/api/projects/example.com/defects/brief/decision").content(decision), guest, 403);
        JsonNode approved = call(post("/api/projects/example.com/defects/brief/decision").content(decision), pm, 200);
        assertThat(approved.get("status").asText()).isEqualTo("APPROVED");
        assertThat(SENT.get(SENT.size() - 1).at("/body/current").asBoolean()).isTrue();
        assertThat(SENT).noneMatch(s -> s.toString().contains("http"));
    }
}
