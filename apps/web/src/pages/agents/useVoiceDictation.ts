import { useState, useRef } from 'react';

export function useVoiceDictation(
  input: string,
  setInput: React.Dispatch<React.SetStateAction<string>>
) {
  const [isListening, setIsListening] = useState<boolean>(false);
  const recognitionRef = useRef<any>(null);
  const baseInputBeforeListeningRef = useRef<string>('');

  function toggleListening() {
    if (isListening) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setIsListening(false);
      return;
    }

    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognition) {
      alert('Your browser does not support native voice dictation (Web Speech API). Please use Chrome or Edge.');
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.lang = 'es-AR';
      recognition.continuous = false;
      recognition.interimResults = false;

      baseInputBeforeListeningRef.current = input;

      recognition.onstart = () => {
        setIsListening(true);
      };

      recognition.onresult = (event: any) => {
        let transcript = '';
        for (let i = 0; i < event.results.length; i++) {
          const res = event.results[i];
          if (res && res[0] && res[0].transcript) {
            transcript += res[0].transcript;
          }
        }

        const spoken = transcript.trim();
        if (spoken) {
          const base = baseInputBeforeListeningRef.current.trim();
          const separator = base.length > 0 ? ' ' : '';
          setInput(`${base}${separator}${spoken}`);
        }
      };

      recognition.onerror = () => {
        setIsListening(false);
      };

      recognition.onend = () => {
        setIsListening(false);
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setIsListening(false);
    }
  }

  return { isListening, toggleListening };
}
