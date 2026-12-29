// ExamExtractor - Extracts questions from exam pages
const ExamExtractor = {
  // Check if current page is supported
  canHandle(url) {
    return url.includes('/exam-ans/mooc2/exam/preview') || url.includes('/exam/test/reVersionTestStartNew');
  },

  extract(doc = document, withContainers = false, parser) {
    return QuestionContainers.extract(doc, withContainers, parser);
  }
};
