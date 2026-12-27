var
  Meter, Track: TBitmapImage;
  ProgressText: TNewStaticText;
  LastPercent: Integer;

procedure PlaceButton(Button: TNewButton; RightEdge, Y, W, H: Integer);
begin
  Button.SetBounds(RightEdge - W, Y, W, H);
  Button.Font.Size := 10;
end;

function MeterLayer(W, H: Integer; Filled: Boolean): TBitmapImage;
var
  I, P, R, G, B: Integer;
begin
  Result := TBitmapImage.Create(WizardForm);
  Result.Parent := WizardForm.InstallingPage;
  Result.AutoSize := False;
  Result.Stretch := False;
  Result.Center := False;
  Result.SetBounds(0, WizardForm.ClientHeight * 12 div 100, W, H);
  Result.Bitmap.Width := W;
  Result.Bitmap.Height := H;
  with Result.Bitmap.Canvas do begin
    for I := 0 to W - 1 do begin
      if Filled then begin
        P := I * 1000 div W;
        R := 218 - P * 198 div 1000;
        G := 53 + P * 183 div 1000;
        B := 253 - P * 6 div 1000;
        Pen.Color := R + G * 256 + B * 65536;
      end else
        Pen.Color := $40332A;
      MoveTo(I, 0);
      LineTo(I, H);
    end;
  end;
end;

procedure CurInstallProgressChanged(CurProgress, MaxProgress: Integer);
var
  Percent: Integer;
begin
  if (MaxProgress <= 0) or (Meter = nil) then Exit;
  Percent := Round(100.0 * CurProgress / MaxProgress);
  if Percent = LastPercent then Exit;
  LastPercent := Percent;
  ProgressText.Caption := IntToStr(Percent) + '%';
  Meter.Width := Track.Width * Percent div 100;
end;

procedure InitializeWizard;
var
  W, H, Pad, BodyWidth, FooterTop, ButtonWidth, ButtonHeight, ButtonTop, Gap: Integer;
begin
  with WizardForm do begin
    W := ClientWidth;
    H := ClientHeight;
    Pad := W * 6 div 100;
    BodyWidth := W - Pad * 2;
    Gap := W div 60;
    ButtonWidth := W * 16 div 100;
    ButtonHeight := H * 8 div 100;
    { Keep the notebook above the divider drawn at 398 of 480 in InstallerArtwork.cs.
      Its default height overlaps the custom buttons at WizardSizePercent=125. }
    FooterTop := H * 398 div 480;
    OuterNotebook.Height := FooterTop - OuterNotebook.Top;
    ButtonTop := FooterTop + (H - FooterTop - ButtonHeight) div 2;
    PlaceButton(CancelButton, W - Pad, ButtonTop, ButtonWidth, ButtonHeight);
    PlaceButton(NextButton, W - Pad - ButtonWidth - Gap, ButtonTop, ButtonWidth, ButtonHeight);
    PlaceButton(BackButton, Pad + ButtonWidth, ButtonTop, ButtonWidth, ButtonHeight);
    MainPanel.Height := H * 41 div 100;
    PageDescriptionLabel.Visible := False;
    PageNameLabel.Font.Size := 17;
    PageNameLabel.Font.Style := [fsBold];
    PageNameLabel.SetBounds(Pad, H * 30 div 100, BodyWidth, H div 10);
    InnerNotebook.SetBounds(Pad, H * 43 div 100, BodyWidth, H * 37 div 100);

    SelectDirBitmapImage.Visible := False;
    SelectDirBrowseLabel.Visible := False;
    SelectDirLabel.Font.Size := 10;
    SelectDirLabel.SetBounds(0, 0, BodyWidth, H div 14);
    DirEdit.Font.Size := 11;
    DirEdit.SetBounds(0, H * 10 div 100, BodyWidth - ButtonWidth - Gap, ButtonHeight);
    PlaceButton(DirBrowseButton, BodyWidth, DirEdit.Top + (DirEdit.Height - ButtonHeight) div 2, ButtonWidth, ButtonHeight);
    DiskSpaceLabel.Font.Color := $C2B19D;
    DiskSpaceLabel.SetBounds(0, H * 22 div 100, BodyWidth, H div 12);
    SelectTasksLabel.Font.Size := 10;
    SelectTasksLabel.SetBounds(0, 0, BodyWidth, H div 14);
    TasksList.BorderStyle := bsNone;
    TasksList.Font.Size := 11;
    TasksList.SetBounds(0, H * 10 div 100, BodyWidth, H div 5);

    FilenameLabel.Visible := False;
    ProgressGauge.Visible := False;
    StatusLabel.Font.Size := 11;
    StatusLabel.SetBounds(0, 0, BodyWidth, H div 12);
    Track := MeterLayer(BodyWidth, H div 60, False);
    Meter := MeterLayer(BodyWidth, H div 60, True);
    Meter.Width := 0;
    ProgressText := TNewStaticText.Create(WizardForm);
    ProgressText.Parent := InstallingPage;
    ProgressText.Font.Size := 12;
    ProgressText.Font.Style := [fsBold];
    ProgressText.Font.Color := $DCE56F;
    ProgressText.SetBounds(0, H * 18 div 100, BodyWidth, H div 10);
    LastPercent := -1;
    CurInstallProgressChanged(0, 100);

    FinishedHeadingLabel.Font.Size := 17;
    FinishedHeadingLabel.SetBounds(Pad, H * 30 div 100, BodyWidth, H div 10);
    FinishedLabel.Font.Size := 10;
    FinishedLabel.SetBounds(Pad, H * 43 div 100, BodyWidth, H div 4);
  end;
end;
