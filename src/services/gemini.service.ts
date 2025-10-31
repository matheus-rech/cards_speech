import { Injectable } from '@angular/core';
import { GoogleGenAI, Chat, Type } from '@google/genai';

export type AiModelType = 'pro' | 'flash' | 'flash-lite';

export interface Source {
  uri: string;
  title: string;
}

export interface GroundingResponse {
  text: string;
  sources: Source[];
}

@Injectable({
  providedIn: 'root',
})
export class GeminiService {
  private ai: GoogleGenAI;
  private chat: Chat | null = null;
  private apiKey: string;

  constructor() {
    this.apiKey = process.env.API_KEY;
    if (!this.apiKey) {
      throw new Error("API_KEY environment variable not set");
    }
    this.ai = new GoogleGenAI({ apiKey: this.apiKey });
  }

  private initializeChat(): void {
    if (!this.chat) {
      this.chat = this.ai.chats.create({
        model: 'gemini-2.5-flash',
        config: {
          systemInstruction: 'You are a friendly and encouraging AI study tutor. Your goal is to help the user understand the topics on their flashcards. Keep your answers concise and clear.',
        },
      });
    }
  }

  async sendMessageStream(
    prompt: string, 
    onChunk: (chunk: string) => void,
    onComplete: (fullResponse: string) => void
  ): Promise<void> {
    this.initializeChat();
    if (!this.chat) {
        throw new Error('Chat not initialized');
    }

    try {
      const result = await this.chat.sendMessageStream({ message: prompt });
      let fullResponse = '';
      for await (const chunk of result) {
        const chunkText = chunk.text;
        fullResponse += chunkText;
        onChunk(chunkText);
      }
      onComplete(fullResponse);
    } catch (error) {
      console.error('Error sending message in chat stream:', error);
      throw new Error('Failed to get response from Gemini chat.');
    }
  }

  async generateContent(prompt: string, modelType: AiModelType): Promise<string> {
    let model = 'gemini-2.5-flash';
    let config = {};

    switch (modelType) {
      case 'pro':
        model = 'gemini-2.5-flash'; // Using flash with thinking for 'pro' tasks
        config = {}; 
        break;
      case 'flash':
        model = 'gemini-2.5-flash';
        config = {};
        break;
      case 'flash-lite':
        model = 'gemini-2.5-flash';
        config = { thinkingConfig: { thinkingBudget: 0 } };
        break;
    }

    try {
      const response = await this.ai.models.generateContent({
        model,
        contents: prompt,
        config,
      });
      return response.text;
    } catch (error) {
      console.error('Error generating content:', error);
      throw new Error('Failed to generate content from Gemini API.');
    }
  }

  async generateContentWithGoogleSearch(prompt: string): Promise<GroundingResponse> {
    const model = 'gemini-2.5-flash';
    try {
      const response = await this.ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          tools: [{googleSearch: {}}],
        },
      });

      const text = response.text;
      const groundingChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks;
      
      const sources: Source[] = (groundingChunks || [])
        .map((chunk: any) => (chunk.web ? { uri: chunk.web.uri, title: chunk.web.title } : null))
        .filter((source: Source | null): source is Source => source !== null && !!source.uri);

      return { text, sources };
    } catch (error) {
      console.error('Error generating content with Google Search:', error);
      throw new Error('Failed to generate grounded content from Gemini API.');
    }
  }

  async transcribeAudio(audioBlob: Blob): Promise<string> {
    const model = 'gemini-2.5-flash';
    try {
      const base64Audio = await this.fileToBase64(audioBlob);
      const audioPart = {
        inlineData: {
          mimeType: audioBlob.type,
          data: base64Audio.split(',')[1],
        },
      };
      const textPart = { text: 'Transcribe the following audio:' };

      const response = await this.ai.models.generateContent({
        model,
        contents: { parts: [textPart, audioPart] },
      });
      return response.text;
    } catch (error) {
      console.error('Error transcribing audio:', error);
      throw new Error('Failed to transcribe audio with Gemini API.');
    }
  }

  async analyzeImage(base64Image: string, prompt: string): Promise<string> {
    const model = 'gemini-2.5-flash';
    try {
        const mimeType = base64Image.substring(base64Image.indexOf(":") + 1, base64Image.indexOf(";"));
        const imageData = base64Image.split(',')[1];

        const imagePart = { inlineData: { mimeType, data: imageData } };
        const textPart = { text: prompt };

        const response = await this.ai.models.generateContent({
            model,
            contents: { parts: [imagePart, textPart] }
        });

        return response.text;
    } catch (error) {
        console.error('Error analyzing image:', error);
        throw new Error('Failed to analyze image with Gemini API.');
    }
  }
  
  async analyzeVideo(base64Video: string, mimeType: string, prompt: string): Promise<string> {
    const model = 'gemini-2.5-pro'; // Using gemini-2.5-pro for video analysis
    try {
        const videoData = base64Video.split(',')[1];

        const videoPart = { inlineData: { mimeType, data: videoData } };
        const textPart = { text: prompt };

        const response = await this.ai.models.generateContent({
            model,
            contents: { parts: [videoPart, textPart] }
        });

        return response.text;
    } catch (error) {
        console.error('Error analyzing video:', error);
        throw new Error('Failed to analyze video with Gemini API.');
    }
  }

  async generateQuizOptions(question: string, correctAnswer: string): Promise<string[]> {
    const model = 'gemini-2.5-flash';
    const prompt = `For the flashcard question "${question}" with the correct answer "${correctAnswer}", generate exactly three plausible but incorrect multiple-choice options. Do not include the correct answer in your response.`;
    
    try {
        const response = await this.ai.models.generateContent({
            model,
            contents: prompt,
            config: {
              responseMimeType: "application/json",
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  incorrect_answers: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.STRING
                    }
                  }
                }
              }
            }
        });
        
        const jsonResponse = JSON.parse(response.text);
        if (jsonResponse.incorrect_answers && Array.isArray(jsonResponse.incorrect_answers)) {
          return jsonResponse.incorrect_answers.slice(0, 3);
        }
        return [];
    } catch (error) {
        console.error('Error generating quiz options:', error);
        throw new Error('Failed to generate quiz options with Gemini API.');
    }
  }

  async textToSpeech(text: string): Promise<Blob> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:synthesizeSpeech?key=${this.apiKey}`;
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            text: text,
            voice: {
              languageCode: 'en-US'
            },
            audioConfig: {
              audioEncoding: 'MP3'
            }
        }),
      });
      if (!response.ok) {
        throw new Error(`TTS API request failed with status ${response.status}`);
      }
      const data = await response.json();
      const audioBase64 = data.audioContent;
      return this.base64ToBlob(audioBase64, 'audio/mp3');
    } catch (error) {
      console.error('Error in textToSpeech:', error);
      throw new Error('Failed to synthesize speech with Gemini API.');
    }
  }

  private base64ToBlob(base64: string, contentType: string): Blob {
    const byteCharacters = atob(base64);
    const byteNumbers = new Array(byteCharacters.length);
    for (let i = 0; i < byteCharacters.length; i++) {
        byteNumbers[i] = byteCharacters.charCodeAt(i);
    }
    const byteArray = new Uint8Array(byteNumbers);
    return new Blob([byteArray], { type: contentType });
  }

  fileToBase64(file: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = error => reject(error);
    });
  }
}