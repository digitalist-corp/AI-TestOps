package com.playops.api.controller;

import com.playops.api.service.LlmGatewayService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import com.playops.api.exception.ApiException;
import java.nio.file.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class AitBriefGatewayTest {
    @Test void authenticatesAndLimitsPrompts(@TempDir Path dir) throws Exception {
        var model=mock(LlmGatewayService.class);
        String credential=java.util.UUID.randomUUID().toString();
        var gateway=new AitBriefGateway(model,Files.writeString(dir.resolve("credential"),credential).toString());
        var req=new AitBriefGateway.Request("P0002","질문");
        assertThrows(ApiException.class,()->gateway.chat("",req));
        assertThrows(ApiException.class,()->gateway.chat(credential,new AitBriefGateway.Request("P0002","x".repeat(16001))));
        verifyNoInteractions(model);
        gateway.chat(credential,req);
        verify(model).chat(isNull(),anyString(),eq("질문"),eq("ait-brief"),eq("P0002"));
    }

    @Test void missingCredentialDisablesOnlyBriefAndRecovers(@TempDir Path dir) throws Exception {
        var model = mock(LlmGatewayService.class);
        Path path = dir.resolve("adapter");
        var gateway = new AitBriefGateway(model, path.toString());
        var req = new AitBriefGateway.Request("P0002", "확인");
        assertEquals(503, assertThrows(ApiException.class, () -> gateway.chat("", req)).getStatus());
        verifyNoInteractions(model);
        String value = java.util.UUID.randomUUID().toString();
        Files.writeString(path, value);
        gateway.chat(value, req);
        verify(model).chat(isNull(), anyString(), eq("확인"), eq("ait-brief"), eq("P0002"));
    }
}
