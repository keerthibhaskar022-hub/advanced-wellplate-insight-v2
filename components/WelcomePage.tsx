import React from 'react';

interface WelcomePageProps {
  onStart: () => void;
}

const Step: React.FC<{ number: number; title: string; children: React.ReactNode }> = ({ number, title, children }) => (
  <li className="flex">
    <span className="flex-shrink-0 flex items-center justify-center w-8 h-8 bg-[--color-accent-primary] text-[--color-accent-primary-text] rounded-full font-bold">
      {number}
    </span>
    <div className="ml-4">
      <h3 className="text-lg font-semibold">{title}</h3>
      <p className="mt-1 text-[--color-text-muted]">{children}</p>
    </div>
  </li>
);

export const WelcomePage: React.FC<WelcomePageProps> = ({ onStart }) => {
  return (
    <div className="flex flex-col items-center text-center p-4 sm:p-8">
      <h2 className="text-3xl sm:text-4xl font-extrabold text-[--color-text-primary] tracking-tight">
        Welcome to the IC50 Analyzer
      </h2>
      <p className="mt-4 max-w-2xl text-lg text-[--color-text-muted]">
        This tool automates the analysis of 96-well plates to determine IC50 values from your images. Follow the steps below to get started.
      </p>

      <div className="mt-10 text-left max-w-3xl w-full">
        <ol className="space-y-8">
          <Step number={1} title="Upload Image">
            Upload a clear, top-down photograph of your well plate. Ensure good lighting and minimal glare for the best results.
          </Step>

          <Step number={2} title="Calibrate the Grid">
            Precisely define the well locations by clicking the centers of the <strong>top-left (A1)</strong>, <strong>top-right (e.g., A12)</strong>, and <strong>bottom-left (e.g., H1)</strong> wells. This 3-point method is highly accurate and automatically corrects for image rotation or skew.
          </Step>

          <Step number={3} title="Set Up Experiment">
            In the side panel, enter the name of your inhibitor and the concentration units (e.g., nM, µM). Lock these details to proceed.
          </Step>

          <Step number={4} title="Assign Wells">
            Use the interactive panel to assign each well's purpose for accurate normalization. 
            <ul className="list-disc list-inside mt-2 space-y-1 text-[--color-text-muted]">
                <li>Select 'Positive Control' (representing maximum viability, V<sub>max</sub>) and click all corresponding wells.</li>
                <li>Select 'Negative Control' (representing minimum viability, V<sub>min</sub>) and click all corresponding wells.</li>
                <li>Add each inhibitor concentration level, select it, and click the corresponding wells on the plate image.</li>
            </ul>
          </Step>

          <Step number={5} title="Compare with Lab Data (Optional)">
            To validate your results, you can enter existing experimental data (concentration, average viability, and standard deviation) using the 'Manual Lab Data Entry' feature. The tool will plot this data alongside its own analysis on the dose-response curve.
          </Step>

          <Step number={6} title="Analyze and Review">
            Click 'Analyze' to process the plate. You will see the calculated IC50 value, a dose-response curve, a heatmap of well viability, and options to export your results as a CSV file or SVG graph.
          </Step>
        </ol>
      </div>

      <div className="mt-12">
        <button
          onClick={onStart}
          className="px-8 py-3 bg-[--color-accent-primary] text-[--color-accent-primary-text] font-semibold rounded-lg shadow-lg hover:bg-[--color-accent-primary-hover] focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 transition-transform transform hover:scale-105"
        >
          Get Started
        </button>
      </div>
    </div>
  );
};
