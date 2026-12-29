const QuestionTree = {
  walk(rootDoc = document) {
    const docs = [], frames = [];
    let loading = 0;
    const visit = doc => {
      docs.push(doc);
      if (doc.readyState === 'loading') loading++;
      for (const frame of doc.querySelectorAll('iframe')) {
        const child = frame.contentDocument;
        if (child?.documentElement) {
          if (child.URL === 'about:blank' && frame.getAttribute('src') && QuestionFrame.allowed(frame)) loading++;
          else visit(child);
        } else if (QuestionFrame.allowed(frame)) {
          if (frame.contentWindow) frames.push(frame);
          else loading++;
        }
      }
    };
    visit(rootDoc);
    return { docs, frames, loading };
  }
};
FK.question.scan.tree = QuestionTree;
