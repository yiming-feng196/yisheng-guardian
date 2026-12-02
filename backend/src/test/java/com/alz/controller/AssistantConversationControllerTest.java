package com.alz.controller;

import com.alz.assistant.ConversationContext;
import com.alz.assistant.ConversationTurn;
import com.alz.assistant.LlmRequestConfig;
import com.alz.assistant.memory.*;
import com.alz.dto.*;
import com.alz.service.impl.RagAssistantServiceImpl;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.core.task.TaskExecutor;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.server.ResponseStatusException;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class AssistantConversationControllerTest {
    private AssistantConversationService service;
    private RagAssistantServiceImpl model;
    private AssistantConversationController controller;
    private final ConversationOwner owner = new ConversationOwner("USER", "test-user");
    private final MockHttpServletRequest request = new MockHttpServletRequest();

    @BeforeEach
    void setup() {
        service = mock(AssistantConversationService.class);
        model = mock(RagAssistantServiceImpl.class);
        var resolver = mock(ConversationOwnerResolver.class);
        when(resolver.resolve(request)).thenReturn(owner);
        controller = new AssistantConversationController(service, resolver, model,
                new ObjectMapper(), mock(TaskExecutor.class));
    }

    private AssistantConversationSummary summary(String id) {
        return new AssistantConversationSummary(id, "对话", 2, 100, 0, false, null, null);
    }

    @Test
    void passesPersistedContextToModelAndSavesReply() {
        var context = new ConversationContext("", List.of(new ConversationTurn(1, "我喜欢兰花", "记住了")));
        var turn = new TurnPreparation("c1", 2, 100, "我喜欢什么？", context);
        var response = new AssistantChatResponse("companion", "小忆", "你喜欢兰花", List.of(), "", List.of(), false);
        when(service.prepareTurn(owner, "c1", "我喜欢什么？")).thenReturn(turn);
        when(model.chat(eq(turn.question()), same(context), isNull())).thenReturn(response);
        when(service.completeTurn(owner, turn, response)).thenReturn(summary("c1"));
        var result = controller.chat(new AssistantConversationChatRequest(turn.question(), "c1", null), request);
        assertSame(response, result.get("response"));
        assertEquals("c1", ((AssistantConversationSummary) result.get("conversation")).id());
        verify(service).completeTurn(owner, turn, response);
        verify(service, never()).create(any(), any());
    }

    @Test
    void createsFirstConversationOnlyAfterMessageValidation() {
        assertThrows(IllegalArgumentException.class, () -> controller.chat(
                new AssistantConversationChatRequest(" ", null, null), request));
        verifyNoInteractions(service, model);
        var context = ConversationContext.empty();
        var turn = new TurnPreparation("new", 1, 100, "你好", context);
        var response = new AssistantChatResponse("companion", "小忆", "你好", List.of(), "", List.of(), false);
        when(service.create(owner, null)).thenReturn(summary("new"));
        when(service.prepareTurn(owner, "new", "你好")).thenReturn(turn);
        when(model.chat(eq("你好"), same(context), isNull())).thenReturn(response);
        when(service.completeTurn(owner, turn, response)).thenReturn(summary("new"));
        controller.chat(new AssistantConversationChatRequest("你好", null, null), request);
        verify(service).create(owner, null);
    }

    @Test
    void modelFailureReleasesTurnAndDoesNotExposeInternalError() {
        var turn = new TurnPreparation("c1", 2, 100, "你好", ConversationContext.empty());
        when(service.prepareTurn(owner, "c1", "你好")).thenReturn(turn);
        when(model.chat(anyString(), any(ConversationContext.class), nullable(LlmRequestConfig.class)))
                .thenThrow(new IllegalStateException("private provider failure"));
        var error = assertThrows(ResponseStatusException.class, () -> controller.chat(
                new AssistantConversationChatRequest("你好", "c1", null), request));
        assertEquals(502, error.getStatusCode().value());
        assertFalse(error.getReason().contains("private"));
        verify(service).failTurn(owner, turn, "回答生成失败，请稍后重试。");
    }

    @Test
    void foreignConversationCannotReachModel() {
        when(service.prepareTurn(owner, "foreign", "你好"))
                .thenThrow(new IllegalArgumentException("对话不存在或无权访问"));
        assertThrows(IllegalArgumentException.class, () -> controller.chat(
                new AssistantConversationChatRequest("你好", "foreign", null), request));
        verifyNoInteractions(model);
    }
}
