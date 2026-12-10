.class public final Ldev/hatch/copyhook/AskHatchProvider;
.super Landroid/content/ContentProvider;
.source "AskHatchProvider.java"


# annotations
.annotation system Ldalvik/annotation/MemberClasses;
    value = {
        Ldev/hatch/copyhook/AskHatchProvider$Tabs;
    }
.end annotation


# static fields
.field static final ACTION:Ljava/lang/String; = "dev.hatch.action.EDIT_COPY"

.field static final EXTRA_PACKAGE:Ljava/lang/String; = "dev.hatch.extra.PACKAGE"

.field static final HATCH:Ljava/lang/String; = "dev.hatch"

.field static final TAG:Ljava/lang/String; = "dev.hatch.copyhook.tab"


# direct methods
.method public constructor <init>()V
    .locals 0

    .line 31
    invoke-direct {p0}, Landroid/content/ContentProvider;-><init>()V

    return-void
.end method

.method static addTab(Landroid/app/Activity;)V
    .locals 10

    .line 63
    invoke-virtual {p0}, Landroid/app/Activity;->isFinishing()Z

    move-result v0

    if-nez v0, :cond_3

    invoke-virtual {p0}, Landroid/app/Activity;->getWindow()Landroid/view/Window;

    move-result-object v0

    if-nez v0, :cond_0

    goto/16 :goto_0

    .line 64
    :cond_0
    invoke-virtual {p0}, Landroid/app/Activity;->getWindow()Landroid/view/Window;

    move-result-object v0

    invoke-virtual {v0}, Landroid/view/Window;->getDecorView()Landroid/view/View;

    move-result-object v0

    .line 65
    instance-of v1, v0, Landroid/widget/FrameLayout;

    if-nez v1, :cond_1

    goto/16 :goto_0

    .line 66
    :cond_1
    move-object v5, v0

    check-cast v5, Landroid/widget/FrameLayout;

    .line 67
    const-string v0, "dev.hatch.copyhook.tab"

    invoke-virtual {v5, v0}, Landroid/widget/FrameLayout;->findViewWithTag(Ljava/lang/Object;)Landroid/view/View;

    move-result-object v1

    if-eqz v1, :cond_2

    goto/16 :goto_0

    .line 68
    :cond_2
    invoke-virtual {p0}, Landroid/app/Activity;->getResources()Landroid/content/res/Resources;

    move-result-object v1

    invoke-virtual {v1}, Landroid/content/res/Resources;->getDisplayMetrics()Landroid/util/DisplayMetrics;

    move-result-object v1

    iget v1, v1, Landroid/util/DisplayMetrics;->density:F

    .line 69
    const-string v2, "dev.hatch.copyhook"

    const/4 v3, 0x0

    invoke-virtual {p0, v2, v3}, Landroid/app/Activity;->getSharedPreferences(Ljava/lang/String;I)Landroid/content/SharedPreferences;

    move-result-object v6

    .line 71
    new-instance v9, Landroid/widget/TextView;

    invoke-direct {v9, p0}, Landroid/widget/TextView;-><init>(Landroid/content/Context;)V

    .line 72
    invoke-virtual {v9, v0}, Landroid/widget/TextView;->setTag(Ljava/lang/Object;)V

    .line 73
    const-string v0, "Ask Hatch"

    invoke-virtual {v9, v0}, Landroid/widget/TextView;->setText(Ljava/lang/CharSequence;)V

    const/4 v0, -0x1

    .line 74
    invoke-virtual {v9, v0}, Landroid/widget/TextView;->setTextColor(I)V

    const/high16 v0, 0x41400000

    const/4 v2, 0x2    # 2.8E-45f

    .line 75
    invoke-virtual {v9, v2, v0}, Landroid/widget/TextView;->setTextSize(IF)V

    .line 76
    const-string v0, "Ask Hatch to change this app"

    invoke-virtual {v9, v0}, Landroid/widget/TextView;->setContentDescription(Ljava/lang/CharSequence;)V

    const/high16 v0, 0x41200000    # 10.0f

    mul-float/2addr v0, v1

    float-to-int v0, v0

    const/high16 v4, 0x40c00000    # 6.0f

    mul-float/2addr v4, v1

    float-to-int v7, v4

    const/high16 v8, 0x41000000    # 8.0f

    mul-float/2addr v8, v1

    float-to-int v8, v8

    .line 77
    invoke-virtual {v9, v0, v7, v8, v7}, Landroid/widget/TextView;->setPadding(IIII)V

    .line 78
    new-instance v0, Landroid/graphics/drawable/GradientDrawable;

    invoke-direct {v0}, Landroid/graphics/drawable/GradientDrawable;-><init>()V

    const v7, -0x33e0e4dc

    .line 79
    invoke-virtual {v0, v7}, Landroid/graphics/drawable/GradientDrawable;->setColor(I)V

    const/high16 v7, 0x41600000    # 14.0f

    mul-float/2addr v1, v7

    const/16 v7, 0x8

    .line 81
    new-array v7, v7, [F

    aput v1, v7, v3

    const/4 v3, 0x1

    aput v1, v7, v3

    const/4 v3, 0x0

    aput v3, v7, v2

    const/4 v2, 0x3

    aput v3, v7, v2

    const/4 v2, 0x4

    aput v3, v7, v2

    const/4 v2, 0x5

    aput v3, v7, v2

    const/4 v2, 0x6

    aput v1, v7, v2

    const/4 v2, 0x7

    aput v1, v7, v2

    invoke-virtual {v0, v7}, Landroid/graphics/drawable/GradientDrawable;->setCornerRadii([F)V

    .line 82
    invoke-virtual {v9, v0}, Landroid/widget/TextView;->setBackground(Landroid/graphics/drawable/Drawable;)V

    .line 83
    invoke-virtual {v9, v4}, Landroid/widget/TextView;->setElevation(F)V

    .line 85
    new-instance v3, Landroid/widget/FrameLayout$LayoutParams;

    const v0, 0x800035

    const/4 v1, -0x2

    invoke-direct {v3, v1, v1, v0}, Landroid/widget/FrameLayout$LayoutParams;-><init>(III)V

    .line 87
    invoke-virtual {p0}, Landroid/app/Activity;->getResources()Landroid/content/res/Resources;

    move-result-object v0

    invoke-virtual {v0}, Landroid/content/res/Resources;->getDisplayMetrics()Landroid/util/DisplayMetrics;

    move-result-object v0

    iget v7, v0, Landroid/util/DisplayMetrics;->heightPixels:I

    .line 88
    const-string v0, "y"

    const v1, 0x3f19999a

    invoke-interface {v6, v0, v1}, Landroid/content/SharedPreferences;->getFloat(Ljava/lang/String;F)F

    move-result v0

    int-to-float v1, v7

    mul-float/2addr v0, v1

    float-to-int v0, v0

    iput v0, v3, Landroid/widget/FrameLayout$LayoutParams;->topMargin:I

    .line 89
    invoke-static {p0}, Landroid/view/ViewConfiguration;->get(Landroid/content/Context;)Landroid/view/ViewConfiguration;

    move-result-object v0

    invoke-virtual {v0}, Landroid/view/ViewConfiguration;->getScaledTouchSlop()I

    move-result v4

    .line 91
    new-instance v2, Ldev/hatch/copyhook/AskHatchProvider$1;

    move-object v8, p0

    invoke-direct/range {v2 .. v8}, Ldev/hatch/copyhook/AskHatchProvider$1;-><init>(Landroid/widget/FrameLayout$LayoutParams;ILandroid/widget/FrameLayout;Landroid/content/SharedPreferences;ILandroid/app/Activity;)V

    invoke-virtual {v9, v2}, Landroid/widget/TextView;->setOnTouchListener(Landroid/view/View$OnTouchListener;)V

    .line 127
    invoke-virtual {v5, v9, v3}, Landroid/widget/FrameLayout;->addView(Landroid/view/View;Landroid/view/ViewGroup$LayoutParams;)V

    :cond_3
    :goto_0
    return-void
.end method

.method static open(Landroid/app/Activity;)V
    .locals 3

    .line 131
    new-instance v0, Landroid/content/Intent;

    const-string v1, "dev.hatch.action.EDIT_COPY"

    invoke-direct {v0, v1}, Landroid/content/Intent;-><init>(Ljava/lang/String;)V

    const-string v1, "dev.hatch"

    .line 132
    invoke-virtual {v0, v1}, Landroid/content/Intent;->setPackage(Ljava/lang/String;)Landroid/content/Intent;

    move-result-object v0

    const-string v1, "dev.hatch.extra.PACKAGE"

    .line 133
    invoke-virtual {p0}, Landroid/app/Activity;->getPackageName()Ljava/lang/String;

    move-result-object v2

    invoke-virtual {v0, v1, v2}, Landroid/content/Intent;->putExtra(Ljava/lang/String;Ljava/lang/String;)Landroid/content/Intent;

    move-result-object v0

    const/high16 v1, 0x10000000

    .line 134
    invoke-virtual {v0, v1}, Landroid/content/Intent;->addFlags(I)Landroid/content/Intent;

    move-result-object v0

    .line 136
    :try_start_0
    invoke-virtual {p0, v0}, Landroid/app/Activity;->startActivity(Landroid/content/Intent;)V

    :try_end_0
    .catch Ljava/lang/RuntimeException; {:try_start_0 .. :try_end_0} :catch_0
    :catch_0

    return-void
.end method


# virtual methods
.method public delete(Landroid/net/Uri;Ljava/lang/String;[Ljava/lang/String;)I
    .locals 0

    const/4 p0, 0x0

    return p0
.end method

.method public getType(Landroid/net/Uri;)Ljava/lang/String;
    .locals 0

    const/4 p0, 0x0

    return-object p0
.end method

.method public insert(Landroid/net/Uri;Landroid/content/ContentValues;)Landroid/net/Uri;
    .locals 0

    const/4 p0, 0x0

    return-object p0
.end method

.method public onCreate()Z
    .locals 2

    .line 39
    invoke-virtual {p0}, Ldev/hatch/copyhook/AskHatchProvider;->getContext()Landroid/content/Context;

    move-result-object p0

    const/4 v0, 0x1

    if-nez p0, :cond_0

    return v0

    .line 41
    :cond_0
    invoke-virtual {p0}, Landroid/content/Context;->getApplicationContext()Landroid/content/Context;

    move-result-object p0

    .line 42
    instance-of v1, p0, Landroid/app/Application;

    if-eqz v1, :cond_1

    check-cast p0, Landroid/app/Application;

    new-instance v1, Ldev/hatch/copyhook/AskHatchProvider$Tabs;

    invoke-direct {v1}, Ldev/hatch/copyhook/AskHatchProvider$Tabs;-><init>()V

    invoke-virtual {p0, v1}, Landroid/app/Application;->registerActivityLifecycleCallbacks(Landroid/app/Application$ActivityLifecycleCallbacks;)V

    :cond_1
    return v0
.end method

.method public query(Landroid/net/Uri;[Ljava/lang/String;Ljava/lang/String;[Ljava/lang/String;Ljava/lang/String;)Landroid/database/Cursor;
    .locals 0

    const/4 p0, 0x0

    return-object p0
.end method

.method public update(Landroid/net/Uri;Landroid/content/ContentValues;Ljava/lang/String;[Ljava/lang/String;)I
    .locals 0

    const/4 p0, 0x0

    return p0
.end method
