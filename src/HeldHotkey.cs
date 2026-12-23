namespace HEXSHIFT.Engine {
 // Timing is separate from Windows input so release/focus/busy behavior is testable.
 sealed class HeldHotkey {
  public const int InitialDelay = 400, RepeatInterval = 200;
  public int Id { get; private set; }
  long due;
  public static bool CanRepeat(string kind) { return kind == "number" || kind == "action"; }
  public void Press(int id, bool repeatable, long now) { Id = repeatable ? id : 0; due = now + InitialDelay; }
  public void Stop() { Id = 0; }
  public bool Poll(long now, bool held, bool allowed, bool busy) {
   if (!held || !allowed) { Stop(); return false; }
   if (Id == 0 || busy || now < due) return false;
   due = now + RepeatInterval;
   return true;
  }
  public void Completed(int id, long now) { if (Id == id) due = System.Math.Max(due, now + RepeatInterval); }
 }
}
