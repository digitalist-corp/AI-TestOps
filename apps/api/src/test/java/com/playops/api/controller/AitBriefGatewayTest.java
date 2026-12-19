package com.playops.api.controller;

import com.playops.api.service.LlmGatewayService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.web.server.ResponseStatusException;
import java.nio.file.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class AitBriefGatewayTest {
    @Test void authenticatesAndLimitsPrompts(@TempDir Path dir) throws Exception {
        var model=mock(LlmGatewayService.class);
        String credential=java.util.UUID.randomUUID().toString();
        var gateway=new AitBriefGateway(model,Files.writeString(dir.resolve("credential"),credential).toString());
        var req=new AitBriefGateway.Request("P0002","질문");
        assertThrows(ResponseStatusException.class,()->gateway.chat("",req));
        assertThrows(ResponseStatusException.class,()->gateway.chat(credential,new AitBriefGateway.Request("P0002","x".repeat(16001))));
        verifyNoInteractions(model);
        gateway.chat(credential,req);
        verify(model).chat(isNull(),anyString(),eq("질문"),eq("ait-brief"),eq("P0002"));
    }
}
