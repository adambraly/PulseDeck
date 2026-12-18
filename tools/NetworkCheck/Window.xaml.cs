using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Shapes;
using System.Windows.Threading;

namespace PulseDeck.NetworkCheck;

public partial class Dashboard : Window
{
    private readonly TextBlock[,] cells = new TextBlock[5, 6];
    private readonly Canvas[] plots = new Canvas[5];
    private readonly DispatcherTimer timer = new() { Interval = TimeSpan.FromMilliseconds(250) };
    private readonly Stopwatch elapsed = new();
    private int minutes = 5;
    private CancellationTokenSource? session;
    private bool closing;
    private string? lastReport;
    private View? latest;
    private static readonly string[] accents = ["#6CDFC3", "#69BCFF", "#B198FF", "#FF896A", "#69E2D4"];
    private static Brush ColorOf(string hex) => (Brush)new BrushConverter().ConvertFromString(hex)!;

    public Dashboard()
    {
        InitializeComponent();
        MaxHeight = SystemParameters.WorkArea.Height;
        MaxWidth = SystemParameters.WorkArea.Width;
        BuildRows();
        Pick(5);
        Draw(new Report(DateTimeOffset.UtcNow, "").Snapshot(DateTimeOffset.UtcNow));
        Source.Text = "You can leave PulseDeck running.";
        Insight.Text = "Start a check, then use PulseDeck as usual. Device readings come from live paired timing logs.";
        timer.Tick += (_, _) => RefreshTime();
        Rail.SizeChanged += (_, _) => RefreshTime();
        Closing += OnClosing;
    }

    private void BuildRows()
    {
        void Add(UIElement item, int row, int column, int span = 1)
        {
            Grid.SetRow(item, row);
            Grid.SetColumn(item, column);
            Grid.SetColumnSpan(item, span);
            Rows.Children.Add(item);
        }
        Rows.RowDefinitions.Add(new RowDefinition { Height = new GridLength(29) });
        string[] head = ["Connection", "Recent readings", "Latest", "Median", "P95", "Peak", "Replies", "Missed"];
        string[] names = ["Router", "Internet", "Autoblow", "AI Ultra", "VacuGlide 2"];
        string[] sub = ["Default gateway · ping", "Cloudflare · TCP", "Public endpoint · TCP", "Paired log · status", "Paired log · status"];
        for (int c = 0; c < head.Length; c++)
            Add(new TextBlock
            {
                Text = head[c],
                Foreground = ColorOf("#ADB4CA"),
                FontSize = 12,
                HorizontalAlignment = c < 2 ? HorizontalAlignment.Left : HorizontalAlignment.Right,
                VerticalAlignment = VerticalAlignment.Center
            }, 0, c);
        for (int i = 0; i < names.Length; i++)
        {
            int row = i + 1;
            Rows.RowDefinitions.Add(new RowDefinition { Height = new GridLength(59) });
            Add(new Border { BorderThickness = new Thickness(0, 1, 0, 0), BorderBrush = ColorOf(i == 3 ? "#424452" : "#292B35") }, row, 0, 8);
            var label = new StackPanel { VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(14, 0, 0, 0) };
            label.Children.Add(new TextBlock { Text = names[i], FontSize = 15, FontWeight = FontWeights.SemiBold });
            label.Children.Add(new TextBlock { Text = sub[i], Foreground = ColorOf("#A5ABC0"), FontSize = 12 });
            Add(label, row, 0);
            Add(new Border
            {
                Background = ColorOf(accents[i]),
                Width = 4,
                Height = 28,
                CornerRadius = new CornerRadius(2),
                HorizontalAlignment = HorizontalAlignment.Left
            }, row, 0);
            plots[i] = new Canvas
            {
                Height = 32,
                VerticalAlignment = VerticalAlignment.Center,
                ClipToBounds = true,
                Background = Brushes.Transparent,
                ToolTip = "Up to 50 recent successful replies. Each row uses its own scale."
            };
            int plot = i;
            plots[i].SizeChanged += (_, _) => { if (latest != null) Plot(plot, latest.Stats[plot]); };
            Add(plots[i], row, 1);
            for (int k = 0; k < 6; k++)
            {
                cells[i, k] = new TextBlock
                {
                    Text = "—",
                    VerticalAlignment = VerticalAlignment.Center,
                    HorizontalAlignment = HorizontalAlignment.Right,
                    FontSize = k == 0 ? 17 : 14,
                    FontWeight = k == 0 ? FontWeights.SemiBold : FontWeights.Normal,
                    Foreground = ColorOf(k == 0 ? accents[i] : "#DEE0EB")
                };
                Add(cells[i, k], row, k + 2);
            }
        }
    }
    private void Plot(int idx, Stats stat)
    {
        var canvas = plots[idx];
        canvas.Children.Clear();
        var points = stat.Values.TakeLast(50).ToArray();
        double w = canvas.ActualWidth;
        if (w < 1) return;
        canvas.Children.Add(new Line { X1 = 0, Y1 = 28, X2 = w, Y2 = 28, Stroke = ColorOf("#343644"), StrokeThickness = 1 });
        if (points.Length == 0) return;
        double max = Math.Max(10, points.Max());
        var line = new Polyline { Stroke = ColorOf(accents[idx]), StrokeThickness = 1.8, StrokeLineJoin = PenLineJoin.Round };
        var shadow = new Polygon { Fill = line.Stroke, Opacity = 0.12 };
        double step = (w - 6) / Math.Max(1, points.Length - 1);
        shadow.Points.Add(new Point(3, 31));
        for (int k = 0; k < points.Length; k++)
        {
            var p = new Point(3 + step * k, 26 - 23 * points[k] / max);
            line.Points.Add(p);
            shadow.Points.Add(p);
        }
        var last = line.Points[^1];
        shadow.Points.Add(new Point(last.X, 31));
        canvas.Children.Add(shadow);
        canvas.Children.Add(line);
        var dot = new Ellipse { Fill = line.Stroke, Width = 5, Height = 5 };
        Canvas.SetLeft(dot, last.X - 2.5);
        Canvas.SetTop(dot, last.Y - 2.5);
        canvas.Children.Add(dot);
    }
    internal void Draw(View view)
    {
        latest = view;
        for (int i = 0; i < 5; i++)
        {
            Stats st = view.Stats[i];
            int?[] values = [st.Last, st.Median, st.P95, st.Peak];
            for (int col = 0; col < 4; col++) cells[i, col].Text = Stats.Show(values[col]);
            cells[i, 4].Text = st.Values.Length.ToString();
            cells[i, 5].Text = st.Missing.ToString();
            cells[i, 5].Foreground = ColorOf(st.Missing > 0 ? "#FFC180" : "#999FB2");
            Plot(i, st);
        }
        Source.Text = view.Source;
        Insight.Text = view.Summary;
        Totals.Text = $"{view.Samples} samples   ·   {view.Delays} slow   ·   {view.Retries} recovered   ·   {view.Stops} failed";
    }

    private void Choose(object sender, RoutedEventArgs e) => Pick(int.Parse((string)((Button)sender).Tag));
    private void Pick(int m)
    {
        minutes = m;
        foreach (Button b in Choices.Children)
        {
            bool selected = (string)b.Tag == m.ToString();
            b.Background = ColorOf(selected ? "#45302F" : "#22242E");
            b.Foreground = ColorOf(selected ? "#FFAC93" : "#C8CADA");
        }
        if (session == null) elapsed.Reset();
        RefreshTime();
    }
    private void RefreshTime()
    {
        var duration = TimeSpan.FromMinutes(minutes);
        var now = elapsed.Elapsed < duration ? elapsed.Elapsed : duration;
#if DIAGNOSTIC_TESTS
        if(preview)now=duration;
#endif
        Progress.Width = Math.Max(0, Rail.ActualWidth * now.TotalSeconds / duration.TotalSeconds);
        Time.Text = now.ToString(@"mm\:ss") + " / " + duration.ToString(@"mm\:ss");
    }
#if DIAGNOSTIC_TESTS
    private bool preview;
    internal void PreviewComplete(View state)
    {
        Draw(state);
        preview=true;
        Dot.Fill=ColorOf("#65DEBE");
        RefreshTime();
        Complete(false);
    }
#endif
    private void Complete(bool ended)
    {
        Status.Text = ended ? "Check ended" : "Check complete";
        ShowDetails.Text = "Report saved locally. Open the report to see the summary and timestamped measurements.";
        Reports.Content = "Open report";
        Source.Text = latest == null ? "Local capture complete" : $"{latest.Stats[3].Values.Length} Ultra replies   ·   {latest.Stats[4].Values.Length} Glide replies";
    }
    private void OpenReports(object sender, RoutedEventArgs e)
    {
        try
        {
            var path = lastReport ?? Capture.Reports;
            Directory.CreateDirectory(path);
            Process.Start(new ProcessStartInfo(path) { UseShellExecute = true });
        }
        catch { Insight.Text = "Could not open the local reports folder."; }
    }

    private async void Toggle(object sender, RoutedEventArgs e)
    {
        if (session != null) { session.Cancel(); return; }
        using var run = new CancellationTokenSource();
        session = run;
        lastReport = null;
        Choices.IsEnabled = false;
        Action.Content = "End check";
        Status.Text = "Measuring";
        Reports.Content = "Open reports";
        Dot.Fill = ColorOf("#65DEBE");
        elapsed.Restart(); timer.Start();
        Draw(new Report(DateTimeOffset.UtcNow, "").Snapshot(DateTimeOffset.UtcNow));
        ShowDetails.Text = "You can minimize this window. Ending this check leaves device playback unchanged.";
        try
        {
            lastReport = await Task.Run(() => MonitorRun.Run(minutes, v => Dispatcher.InvokeAsync(() => Draw(v)), run.Token));
            Complete(run.IsCancellationRequested);
        }
        catch
        {
            Dot.Fill = ColorOf("#FFBB72");
            Status.Text = "Check interrupted";
            ShowDetails.Text = "Check folder access and network availability. Any samples already saved are in the reports folder.";
        }
        finally
        {
            elapsed.Stop(); timer.Stop(); RefreshTime();
            session = null;
            Choices.IsEnabled = true;
            Action.Content = "Start check";
            if (closing) Close();
        }
    }
    private void OnClosing(object? sender, CancelEventArgs e)
    {
        if (session == null) return;
        e.Cancel = true;
        closing = true;
        session.Cancel();
    }
}
