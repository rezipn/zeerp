import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Smv } from './smv';

describe('Smv', () => {
  let component: Smv;
  let fixture: ComponentFixture<Smv>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Smv],
    }).compileComponents();

    fixture = TestBed.createComponent(Smv);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
