package com.alz.screening.application;

import com.alz.config.StoragePaths;
import com.alz.entity.AudioDiagnosis;
import com.alz.entity.PdfReport;
import com.alz.screening.domain.ScreeningTaskStatus;
import com.alz.screening.persistence.ScreeningTaskMapper;
import com.alz.screening.pdf.ScreeningPdfGenerator;
import com.alz.service.DiagnosisReportService;
import com.alz.service.PdfReportService;
import com.alz.service.PythonService;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.annotation.Profile;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

@Component
@Profile("local-native")
@EnableScheduling
@ConditionalOnProperty(name = "app.screening.local.enabled", havingValue = "true")
public class LocalScreeningWorker {
    private final ScreeningTaskMapper tasks;
    private final StoragePaths paths;
    private final PythonService python;
    private final DiagnosisReportService reports;
    private final PdfReportService pdfs;
    private final ScreeningPdfGenerator generator;
    private final TransactionTemplate transaction;
    private static final org.slf4j.Logger log = org.slf4j.LoggerFactory.getLogger(LocalScreeningWorker.class);
    private volatile boolean ready;

    public LocalScreeningWorker(ScreeningTaskMapper tasks, StoragePaths paths, PythonService python,
            DiagnosisReportService reports, PdfReportService pdfs, ScreeningPdfGenerator generator,
            PlatformTransactionManager manager) {
        this.tasks = tasks; this.paths = paths; this.python = python;
        this.reports = reports; this.pdfs = pdfs; this.generator = generator;
        this.transaction = new TransactionTemplate(manager);
    }

    @EventListener(ApplicationReadyEvent.class)
    public void recover() {
        tasks.recoverLocalTasks();
        ready = true;
    }

    @Scheduled(fixedDelay = 2000)
    public void processNext() {
        if (!ready) return;
        String id = tasks.nextLocalTask();
        if (id == null || tasks.claimLocalTask(id) == 0) return;
        var task = tasks.findById(id);
        int attempt = task.getAttemptCount();
        try {
            // 复用已有语音分析、报告存储和 PDF 生成器；任务保留在数据库中。
            AudioDiagnosis diagnosis = python.getDiagnosisReport(paths.resolveAudio(task.getAudioName()).toString());
            transaction.executeWithoutResult(status -> {
                tasks.lockLocalTask(id);
                var current = tasks.findById(id);
                if (current.getAttemptCount() != attempt) return;
                if (current.getStatus() == ScreeningTaskStatus.CANCEL_REQUESTED) {
                    tasks.markCancelled(id, attempt); return;
                }
                if (current.getStatus().isTerminal()) return;
                reports.saveReportForTask(current.getUserId(), current.getAudioName(), id, diagnosis);
                tasks.markPdfQueued(id, attempt, diagnosis.getModelVersion());
                var generated = generator.generate(current, reports.findByScreeningTaskId(id));
                PdfReport pdf = new PdfReport();
                pdf.setScreeningTaskId(id); pdf.setUserId(current.getUserId());
                pdf.setAudioName(current.getAudioName()); pdf.setPdfName(generated.pdfName());
                pdf.setFileSha256(generated.sha256()); pdf.setFileSize(generated.size());
                pdfs.save(pdf);
                tasks.markCompleted(id, attempt);
            });
        } catch (Exception exception) {
            log.warn("Local observation task {} failed: {}", id, exception.toString());
            var current = tasks.findById(id);
            if (current.getStatus() == ScreeningTaskStatus.CANCEL_REQUESTED) tasks.markCancelled(id, attempt);
            else tasks.markFailed(id, attempt, "LOCAL_ANALYSIS", "ANALYSIS_FAILED",
                    "分析服务处理失败，请检查服务连接后重试。");
        }
    }
}
