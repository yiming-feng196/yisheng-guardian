package com.alz.assistant;

import com.alz.config.StoragePaths;
import com.alz.controller.AssistantSpeechController;
import com.alz.exception.ScreeningServiceException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockMultipartFile;
import java.nio.file.Path;
import java.nio.file.Files;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class WakeWordTest {
    @TempDir Path directory;
    private final SpeechTranscriptionService speech=mock(SpeechTranscriptionService.class);
    private AssistantSpeechController controller() { return new AssistantSpeechController(speech,new StoragePaths(directory.toString(),directory.toString(),directory.toString())); }
    private MockMultipartFile audio() { return new MockMultipartFile("file","wake.aac","audio/aac",new byte[]{1,2,3}); }
    @Test void detectsRepeatedNameWithoutReturningOrRetainingTranscript() throws Exception {
        when(speech.transcribe(any())).thenReturn("小艺，小忆。你好！");
        var result=controller().wake(audio());
        assertEquals(true,result.get("detected")); assertFalse(result.containsKey("transcription"));
        try(var paths=Files.list(directory)) { assertEquals(0,paths.count()); }
        when(speech.transcribe(any())).thenReturn("我在小区里散步");
        assertEquals(false,controller().wake(audio()).get("detected"));
    }
    @Test void silenceIsNotWakeAndTemporaryFileIsDeletedOnServiceFailure() throws Exception {
        when(speech.transcribe(any())).thenThrow(new SpeechTranscriptionService.NoSpeechException("silence"));
        assertEquals(false,controller().wake(audio()).get("detected"));
        doThrow(new ScreeningServiceException("offline")).when(speech).transcribe(any());
        assertThrows(ScreeningServiceException.class,()->controller().wake(audio()));
        try(var paths=Files.list(directory)) { assertEquals(0,paths.count()); }
    }
}
