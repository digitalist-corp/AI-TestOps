package com.playops.api.controller;

import com.playops.api.dto.AitBriefDtos.DecisionRequest;
import com.playops.api.dto.AitBriefDtos.Key;
import com.playops.api.dto.AitBriefDtos.View;
import com.playops.api.entity.User;
import com.playops.api.service.AitBriefService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.*;

/** AIT Brief 근거 검토. 조회는 멤버 모두, 분석 · 결정(POST)은 PM · 관리자 (ProjectAccessInterceptor + 서비스에서 다시 확인). */
@RestController
@RequestMapping("/api/projects/{projectId}/defects/brief")
public class AitBriefController {

    private final AitBriefService service;

    public AitBriefController(AitBriefService service) {
        this.service = service;
    }

    @GetMapping("/preferences")
    public AitBriefService.Preferences preferences(@PathVariable String projectId, HttpServletRequest http) {
        return service.preferences(projectId, (User) http.getAttribute("currentUser"));
    }

    @PostMapping("/preferences")
    public AitBriefService.Preferences updatePreferences(@PathVariable String projectId,
            @RequestBody AitBriefService.Preferences body, HttpServletRequest http) {
        return service.updatePreferences(projectId, (User) http.getAttribute("currentUser"), body);
    }

    @GetMapping
    public View view(@PathVariable String projectId, @RequestParam String specPath, @RequestParam String grep,
                     HttpServletRequest http) {
        return service.view(projectId, specPath, grep, (User) http.getAttribute("currentUser"));
    }

    @PostMapping
    public View analyze(@PathVariable String projectId, @RequestBody Key key, HttpServletRequest http) {
        return service.analyze(projectId, key.specPath(), key.grep(), (User) http.getAttribute("currentUser"));
    }

    @PostMapping("/decision")
    public View decide(@PathVariable String projectId, @RequestBody DecisionRequest request, HttpServletRequest http) {
        return service.decide(projectId, request, (User) http.getAttribute("currentUser"));
    }
}
