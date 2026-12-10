.class Ldev/hatch/copyhook/AskHatchProvider$1;
.super Ljava/lang/Object;
.source "AskHatchProvider.java"

# interfaces
.implements Landroid/view/View$OnTouchListener;


# annotations
.annotation system Ldalvik/annotation/EnclosingMethod;
    value = Ldev/hatch/copyhook/AskHatchProvider;->addTab(Landroid/app/Activity;)V
.end annotation

.annotation system Ldalvik/annotation/InnerClass;
    accessFlags = 0x0
    name = null
.end annotation


# instance fields
.field downY:F

.field dragging:Z

.field startTop:I

.field final synthetic val$activity:Landroid/app/Activity;

.field final synthetic val$height:I

.field final synthetic val$lp:Landroid/widget/FrameLayout$LayoutParams;

.field final synthetic val$prefs:Landroid/content/SharedPreferences;

.field final synthetic val$root:Landroid/widget/FrameLayout;

.field final synthetic val$slop:I


# direct methods
.method constructor <init>(Landroid/widget/FrameLayout$LayoutParams;ILandroid/widget/FrameLayout;Landroid/content/SharedPreferences;ILandroid/app/Activity;)V
    .locals 0
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "()V"
        }
    .end annotation

    .line 91
    iput-object p1, p0, Ldev/hatch/copyhook/AskHatchProvider$1;->val$lp:Landroid/widget/FrameLayout$LayoutParams;

    iput p2, p0, Ldev/hatch/copyhook/AskHatchProvider$1;->val$slop:I

    iput-object p3, p0, Ldev/hatch/copyhook/AskHatchProvider$1;->val$root:Landroid/widget/FrameLayout;

    iput-object p4, p0, Ldev/hatch/copyhook/AskHatchProvider$1;->val$prefs:Landroid/content/SharedPreferences;

    iput p5, p0, Ldev/hatch/copyhook/AskHatchProvider$1;->val$height:I

    iput-object p6, p0, Ldev/hatch/copyhook/AskHatchProvider$1;->val$activity:Landroid/app/Activity;

    invoke-direct {p0}, Ljava/lang/Object;-><init>()V

    return-void
.end method


# virtual methods
.method public onTouch(Landroid/view/View;Landroid/view/MotionEvent;)Z
    .locals 5

    .line 97
    invoke-virtual {p2}, Landroid/view/MotionEvent;->getActionMasked()I

    move-result v0

    const/4 v1, 0x0

    const/4 v2, 0x1

    if-eqz v0, :cond_6

    if-eq v0, v2, :cond_4

    const/4 v3, 0x2

    if-eq v0, v3, :cond_1

    const/4 p0, 0x3

    if-eq v0, p0, :cond_0

    return v1

    :cond_0
    return v2

    .line 104
    :cond_1
    invoke-virtual {p2}, Landroid/view/MotionEvent;->getRawY()F

    move-result p2

    iget v0, p0, Ldev/hatch/copyhook/AskHatchProvider$1;->downY:F

    sub-float/2addr p2, v0

    .line 105
    iget-boolean v0, p0, Ldev/hatch/copyhook/AskHatchProvider$1;->dragging:Z

    if-nez v0, :cond_2

    invoke-static {p2}, Ljava/lang/Math;->abs(F)F

    move-result v0

    iget v3, p0, Ldev/hatch/copyhook/AskHatchProvider$1;->val$slop:I

    int-to-float v3, v3

    cmpl-float v0, v0, v3

    if-lez v0, :cond_2

    iput-boolean v2, p0, Ldev/hatch/copyhook/AskHatchProvider$1;->dragging:Z

    .line 106
    :cond_2
    iget-boolean v0, p0, Ldev/hatch/copyhook/AskHatchProvider$1;->dragging:Z

    if-eqz v0, :cond_3

    .line 107
    iget-object v0, p0, Ldev/hatch/copyhook/AskHatchProvider$1;->val$root:Landroid/widget/FrameLayout;

    invoke-virtual {v0}, Landroid/widget/FrameLayout;->getHeight()I

    move-result v0

    invoke-virtual {p1}, Landroid/view/View;->getHeight()I

    move-result v3

    sub-int/2addr v0, v3

    invoke-static {v1, v0}, Ljava/lang/Math;->max(II)I

    move-result v0

    .line 108
    iget-object v3, p0, Ldev/hatch/copyhook/AskHatchProvider$1;->val$lp:Landroid/widget/FrameLayout$LayoutParams;

    iget v4, p0, Ldev/hatch/copyhook/AskHatchProvider$1;->startTop:I

    int-to-float v4, v4

    add-float/2addr v4, p2

    float-to-int p2, v4

    invoke-static {v0, p2}, Ljava/lang/Math;->min(II)I

    move-result p2

    invoke-static {v1, p2}, Ljava/lang/Math;->max(II)I

    move-result p2

    iput p2, v3, Landroid/widget/FrameLayout$LayoutParams;->topMargin:I

    .line 109
    iget-object p0, p0, Ldev/hatch/copyhook/AskHatchProvider$1;->val$lp:Landroid/widget/FrameLayout$LayoutParams;

    invoke-virtual {p1, p0}, Landroid/view/View;->setLayoutParams(Landroid/view/ViewGroup$LayoutParams;)V

    :cond_3
    return v2

    .line 113
    :cond_4
    iget-boolean p2, p0, Ldev/hatch/copyhook/AskHatchProvider$1;->dragging:Z

    if-eqz p2, :cond_5

    .line 114
    iget-object p1, p0, Ldev/hatch/copyhook/AskHatchProvider$1;->val$prefs:Landroid/content/SharedPreferences;

    invoke-interface {p1}, Landroid/content/SharedPreferences;->edit()Landroid/content/SharedPreferences$Editor;

    move-result-object p1

    iget-object p2, p0, Ldev/hatch/copyhook/AskHatchProvider$1;->val$lp:Landroid/widget/FrameLayout$LayoutParams;

    iget p2, p2, Landroid/widget/FrameLayout$LayoutParams;->topMargin:I

    int-to-float p2, p2

    iget p0, p0, Ldev/hatch/copyhook/AskHatchProvider$1;->val$height:I

    invoke-static {v2, p0}, Ljava/lang/Math;->max(II)I

    move-result p0

    int-to-float p0, p0

    div-float/2addr p2, p0

    const-string p0, "y"

    invoke-interface {p1, p0, p2}, Landroid/content/SharedPreferences$Editor;->putFloat(Ljava/lang/String;F)Landroid/content/SharedPreferences$Editor;

    move-result-object p0

    invoke-interface {p0}, Landroid/content/SharedPreferences$Editor;->apply()V

    goto :goto_0

    .line 116
    :cond_5
    invoke-virtual {p1}, Landroid/view/View;->performClick()Z

    .line 117
    iget-object p0, p0, Ldev/hatch/copyhook/AskHatchProvider$1;->val$activity:Landroid/app/Activity;

    invoke-static {p0}, Ldev/hatch/copyhook/AskHatchProvider;->open(Landroid/app/Activity;)V

    :goto_0
    return v2

    .line 99
    :cond_6
    invoke-virtual {p2}, Landroid/view/MotionEvent;->getRawY()F

    move-result p1

    iput p1, p0, Ldev/hatch/copyhook/AskHatchProvider$1;->downY:F

    .line 100
    iget-object p1, p0, Ldev/hatch/copyhook/AskHatchProvider$1;->val$lp:Landroid/widget/FrameLayout$LayoutParams;

    iget p1, p1, Landroid/widget/FrameLayout$LayoutParams;->topMargin:I

    iput p1, p0, Ldev/hatch/copyhook/AskHatchProvider$1;->startTop:I

    .line 101
    iput-boolean v1, p0, Ldev/hatch/copyhook/AskHatchProvider$1;->dragging:Z

    return v2
.end method
