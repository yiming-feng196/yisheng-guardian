package com.alz.validation;

import com.alz.config.StoragePaths;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.HttpStatusCodeException;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import java.io.*;
import java.nio.file.*;
import java.util.Map;
import java.util.UUID;

@Component
public class AudioUploadNormalizer {
    private final RestTemplate client;
    private final String url;
    private final StoragePaths paths;

    @Autowired
    public AudioUploadNormalizer(@Value("${app.python.normalization-url:}") String url, StoragePaths paths) {
        var factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(3000);
        factory.setReadTimeout(60000);
        this.client = new RestTemplate(factory);
        this.url = url;
        this.paths = paths;
    }

    AudioUploadNormalizer(RestTemplate client, String url, StoragePaths paths) {
        this.client = client; this.url = url; this.paths = paths;
    }

    public MultipartFile normalize(MultipartFile file) throws IOException {
        if (file == null || file.isEmpty() || file.getSize() > 25L * 1024 * 1024)
            throw new IllegalArgumentException("录音为空或超过 25 MB");
        byte[] header;
        try (var input = file.getInputStream()) { header = input.readNBytes(12); }
        if (header.length >= 12 && header[0] == 'R' && header[1] == 'I' && header[2] == 'F' && header[3] == 'F')
            return file;
        boolean aac = header.length >= 7 && (header[0] & 255) == 255 && (header[1] & 246) == 240;
        boolean m4a = header.length >= 12 && header[4] == 'f' && header[5] == 't' && header[6] == 'y' && header[7] == 'p';
        if (!aac && !m4a) throw new IllegalArgumentException("不支持这段录音的实际格式，请重新录制");
        if (url == null || url.isBlank()) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                "后端尚未配置手机录音转换服务，请更新并启动语音服务");
        Files.createDirectories(paths.audioDirectory());
        Path temporary = paths.resolveAudio("normalize-" + UUID.randomUUID() + (aac ? ".aac" : ".m4a"));
        try {
            file.transferTo(temporary);
            byte[] wav = client.postForObject(url, Map.of("audio_path", temporary.toString()), byte[].class);
            if (wav == null || wav.length < 44 || wav.length > 25L * 1024 * 1024)
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "录音转换服务返回无效数据");
            return new PcmFile(wav);
        } catch (HttpStatusCodeException error) {
            if (error.getStatusCode().value() == 422 || error.getStatusCode().value() == 400)
                throw new IllegalArgumentException("录音无法解码或时长不合规，请重新录制");
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "录音转换服务暂不可用，请稍后重试");
        } catch (RestClientException error) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "无法连接录音转换服务，请确认电脑语音服务已启动");
        } finally {
            Files.deleteIfExists(temporary);
        }
    }

    private record PcmFile(byte[] bytes) implements MultipartFile {
        public String getName() { return "file"; }
        public String getOriginalFilename() { return "normalized.wav"; }
        public String getContentType() { return "audio/wav"; }
        public boolean isEmpty() { return bytes.length == 0; }
        public long getSize() { return bytes.length; }
        public byte[] getBytes() { return bytes; }
        public InputStream getInputStream() { return new ByteArrayInputStream(bytes); }
        public void transferTo(File destination) throws IOException { Files.write(destination.toPath(), bytes); }
    }
}
