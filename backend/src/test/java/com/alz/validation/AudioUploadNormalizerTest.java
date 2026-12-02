package com.alz.validation;

import com.alz.config.StoragePaths;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestTemplate;
import java.nio.file.*;
import java.nio.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.*;
import static org.springframework.test.web.client.response.MockRestResponseCreators.*;

class AudioUploadNormalizerTest {
    @TempDir Path directory;
    private StoragePaths paths() { return new StoragePaths(directory.toString(),directory.toString(),directory.toString()); }
    private byte[] wav() {
        var b=ByteBuffer.allocate(64044).order(ByteOrder.LITTLE_ENDIAN);
        b.put("RIFF".getBytes()).putInt(64036).put("WAVEfmt ".getBytes()).putInt(16)
            .putShort((short)1).putShort((short)1).putInt(16000).putInt(32000)
            .putShort((short)2).putShort((short)16).put("data".getBytes()).putInt(64000);
        return b.array();
    }
    @Test void keepsExistingWaveWithoutCallingConverter() throws Exception {
        var file=new MockMultipartFile("file","old.wav","audio/wav",wav());
        assertSame(file,new AudioUploadNormalizer("",paths()).normalize(file));
    }
    @Test void convertsAacAndCleansStagingFileBeforePcmValidation() throws Exception {
        var rest=new RestTemplate();var server=MockRestServiceServer.bindTo(rest).build();
        server.expect(requestTo("http://localhost/normalize")).andExpect(method(HttpMethod.POST))
            .andRespond(withSuccess(wav(),MediaType.parseMediaType("audio/wav")));
        var file=new MockMultipartFile("file","mobile.aac","audio/aac",new byte[]{(byte)255,(byte)241,96,64,1,31,(byte)252,1,2,3,4,5});
        var normalized=new AudioUploadNormalizer(rest,"http://localhost/normalize",paths()).normalize(file);
        assertEquals(2,new AudioUploadValidator().validateAndMeasureDuration(normalized));
        try(var files=Files.list(directory)) { assertEquals(0,files.count()); }
        server.verify();
    }
    @Test void rejectsFakeAudioEvenWhenNamedAac() {
        var file=new MockMultipartFile("file","fake.aac","audio/aac",new byte[20]);
        assertThrows(IllegalArgumentException.class,()->new AudioUploadNormalizer("",paths()).normalize(file));
    }
    @Test void failedConversionCleansUpAndNeverReturnsUploadSuccess() throws Exception {
        var rest=new RestTemplate();var server=MockRestServiceServer.bindTo(rest).build();
        server.expect(requestTo("http://localhost/normalize")).andRespond(withStatus(org.springframework.http.HttpStatus.UNPROCESSABLE_ENTITY));
        var file=new MockMultipartFile("file","bad.aac","audio/aac",new byte[]{(byte)255,(byte)241,96,64,1,31,(byte)252,1,2,3,4,5});
        assertThrows(IllegalArgumentException.class,()->new AudioUploadNormalizer(rest,"http://localhost/normalize",paths()).normalize(file));
        try(var files=Files.list(directory)) { assertEquals(0,files.count()); }
    }
}
