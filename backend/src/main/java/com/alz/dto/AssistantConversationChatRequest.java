package com.alz.dto;

public record AssistantConversationChatRequest(String message, String conversationId,
                                               AssistantModelSettings modelSettings) { }
