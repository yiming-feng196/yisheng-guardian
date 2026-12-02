import importlib.util
import io
import json
import sys
import unittest
from pathlib import Path
from unittest.mock import Mock, patch
ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/'voice-service'))
sys.path.insert(0,str(ROOT/'screening-service/app'))
import observation
from quality import AudioQuality

class ObservationTest(unittest.TestCase):
    def test_failed_quality_does_not_transcribe_or_request_model(self):
        q=AudioQuality(1,16000,1,-60,0,1,False,['录音音量过低'])
        model=Mock()
        with patch('quality.WavQualityAnalyzer') as analyzer, patch('observation.urlopen') as http:
            analyzer.return_value.analyze.return_value=q
            result=observation.analyze(Path('fixture.wav'),model,ROOT)
        model.transcribe.assert_not_called();http.assert_not_called()
        self.assertFalse(result['quality_passed']);self.assertIsNone(result['risk_score'])

    def test_model_uses_final_answer_and_explicitly_disables_thinking(self):
        q=AudioQuality(30,16000,1,-20,0,.2,True,[])
        model=Mock();segment=Mock();segment.text='用于测试的讲述'
        model.transcribe.return_value=([segment],None)
        response=io.BytesIO(json.dumps({'choices':[{'message':{'content':'讲述内容摘要\n测试报告'}}]}).encode())
        with patch('quality.WavQualityAnalyzer') as analyzer,patch.dict('os.environ',{'DEEPSEEK_API_KEY':'test-only'}),patch('observation.urlopen',return_value=response) as http:
            analyzer.return_value.analyze.return_value=q
            result=observation.analyze(Path('fixture.wav'),model,ROOT)
        payload=json.loads(http.call_args.args[0].data)
        self.assertEqual(payload['thinking'],{'type':'disabled'})
        self.assertIn('测试报告',result['report'])
        self.assertEqual(result['risk_level'],'INCONCLUSIVE');self.assertIsNone(result['risk_score'])

if __name__=='__main__':unittest.main()
