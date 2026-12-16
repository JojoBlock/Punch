# Python, Machine Learning, Deep Learning

Aarif's laptop has Python 3.14. In Punch chat, `py: <code>` runs Python offline, no API. Keep code short, print the result, no input().

## Python basics
- Files: pathlib Path, read_text/write_text, glob("*.pdf"), shutil.copy/move, os.path.exists.
- Data: json.loads/dumps, csv module, collections.Counter, sorted(key=), list/dict comprehensions.
- Errors: try/except, print the real error, never hide it.
- Install a library only when Aarif agrees: pip install <name>. Check first: py: import importlib.util; print(importlib.util.find_spec("pandas"))

## NumPy / Pandas
- np.array, shape, mean/median/std, np.where, reshape, random.seed for repeatable results.
- pd.read_csv/read_excel, df.head(), df.describe(), df.dropna(), df.groupby("col").sum(), df.to_csv(index=False).
- Clean data first: missing values, duplicates, wrong types, outliers. Never train on dirty data blindly.

## Images / files (Pillow, OpenCV)
- PIL Image.open, resize, convert("RGB"), save quality=85. Batch resize/rename in Downloads.
- cv2.imread, cvtColor, resize, GaussianBlur, threshold, findContours. Check image is not None.

## Machine Learning (scikit-learn)
- Flow: load data, clean, split train_test_split(test_size=0.2, random_state=42), fit, predict, score.
- Models: LinearRegression, RandomForestClassifier, LogisticRegression, KMeans clustering.
- Metrics: accuracy, confusion_matrix, classification_report, mean_absolute_error. Accuracy alone can lie on imbalanced data.
- Scale features (StandardScaler) for distance/linear models, not needed for trees.
- Save model: joblib.dump(model, "model.pkl"), load later.

## Deep Learning (PyTorch)
- Tensor, nn.Module, forward(), loss = nn.CrossEntropyLoss(), optimizer Adam lr=0.001, epochs loop, model.train()/eval(), torch.no_grad() for prediction.
- GPU check: torch.cuda.is_available(). On CPU keep models small.
- Overfitting signs: train accuracy high, test low. Fix: more data, dropout, fewer epochs, simpler model.

## Honest limits
- Aarif is learning Generative AI, not expert yet. Explain simply, Hinglish if he writes Hinglish.
- Heavy training needs time/GPU; small scripts and inference run fine offline.
