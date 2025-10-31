import { Component, ChangeDetectionStrategy, input, signal, computed, effect } from '@angular/core';
import { CommonModule, DecimalPipe } from '@angular/common';
import { GeminiService } from '../services/gemini.service';
import { Flashcard } from '../app.component';
import { inject } from '@angular/core';

interface QuizCard extends Flashcard {
  options: string[];
  userAnswer?: string;
}

type QuizState = 'generating' | 'in-progress' | 'finished' | 'error';

@Component({
  selector: 'app-quiz',
  standalone: true,
  imports: [CommonModule, DecimalPipe],
  templateUrl: './quiz.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class QuizComponent {
  flashcards = input.required<Flashcard[]>();

  private geminiService = inject(GeminiService);

  quizState = signal<QuizState>('generating');
  quizCards = signal<QuizCard[]>([]);
  currentQuestionIndex = signal(0);
  score = signal(0);
  
  currentCard = computed(() => this.quizCards()[this.currentQuestionIndex()]);
  finalPercentage = computed(() => this.quizCards().length > 0 ? (this.score() / this.quizCards().length) * 100 : 0);
  wrongAnswers = computed(() => this.quizCards().filter(c => c.userAnswer !== c.answer));
  
  constructor() {
    effect(() => {
        this.startQuiz();
    }, { allowSignalWrites: true });
  }

  async startQuiz(quizOnWrong = false): Promise<void> {
    this.quizState.set('generating');
    this.score.set(0);
    this.currentQuestionIndex.set(0);
    
    const cardsToQuiz = quizOnWrong ? this.wrongAnswers() : this.flashcards();

    if (cardsToQuiz.length === 0) {
      // If no cards, maybe show a message instead of getting stuck in generating
      this.quizState.set('finished'); 
      return;
    }

    try {
      const generatedCards = await Promise.all(
        cardsToQuiz.map(async (card) => {
          const incorrectOptions = await this.geminiService.generateQuizOptions(card.question, card.answer);
          const allOptions = this.shuffleArray([card.answer, ...incorrectOptions]);
          return { ...card, options: allOptions, userAnswer: undefined };
        })
      );
      this.quizCards.set(generatedCards);
      this.quizState.set('in-progress');
    } catch(error) {
      console.error("Failed to generate quiz:", error);
      this.quizState.set('error');
    }
  }

  selectAnswer(option: string): void {
    const card = this.currentCard();
    if (!card || card.userAnswer) return;

    if (option === card.answer) {
      this.score.update(s => s + 1);
    }
    
    this.quizCards.update(cards => {
        cards[this.currentQuestionIndex()].userAnswer = option;
        return [...cards];
    });
  }

  nextQuestion(): void {
    if (this.currentQuestionIndex() < this.quizCards().length - 1) {
      this.currentQuestionIndex.update(i => i + 1);
    } else {
      this.quizState.set('finished');
    }
  }

  private shuffleArray<T>(array: T[]): T[] {
    for (let i = array.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [array[i], array[j]] = [array[j], array[i]];
    }
    return array;
  }
}
