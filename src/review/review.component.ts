import { Component, ChangeDetectionStrategy, input, signal, computed, effect } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Flashcard } from '../app.component';

@Component({
  selector: 'app-review',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './review.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReviewComponent {
  flashcards = input.required<Flashcard[]>();
  
  currentIndex = signal(0);
  showAnswer = signal(false);

  currentCard = computed(() => this.flashcards()[this.currentIndex()]);

  constructor() {
    // Reset to first card if the deck changes
    effect(() => {
      this.flashcards(); // dependency
      this.currentIndex.set(0);
      this.showAnswer.set(false);
    });
  }

  nextCard(): void {
    if (this.currentIndex() < this.flashcards().length - 1) {
      this.currentIndex.update(i => i + 1);
      this.showAnswer.set(false);
    }
  }

  prevCard(): void {
    if (this.currentIndex() > 0) {
      this.currentIndex.update(i => i - 1);
      this.showAnswer.set(false);
    }
  }

  toggleAnswer(): void {
    this.showAnswer.update(v => !v);
  }
}
