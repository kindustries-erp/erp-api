Option Explicit

' Highlight the active row and column. The colour comes from conditional formatting,
' this code only repaints the screen, so Undo and copy mode are kept.
Private Const FLAG_NAME As String = "ERP_HIGHLIGHT"

Private Sub Workbook_Activate()
    Application.OnKey "^+h", "'" & Replace(Me.Name, "'", "''") & "'!ThisWorkbook.ToggleHighlight"
End Sub

Private Sub Workbook_Deactivate()
    Application.OnKey "^+h"
End Sub

Private Sub Workbook_SheetSelectionChange(ByVal Sh As Object, ByVal Target As Range)
    Application.ScreenUpdating = True
End Sub

' Ctrl+Shift+H
Public Sub ToggleHighlight()
    With Me.Names(FLAG_NAME)
        If .RefersTo = "=TRUE" Then
            .RefersTo = "=FALSE"
        Else
            .RefersTo = "=TRUE"
        End If
    End With
    Application.ScreenUpdating = True
End Sub
